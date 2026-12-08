import crypto from "node:crypto";
import { ApplicationStatus, Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import {
  getStartOfDayInTimezone,
  normalizeTimezone,
} from "../../lib/timezone";
import {
  generateCoverLetterAndAnswers,
  generateRecruiterOutreachEmail,
} from "../ai/ai-provider";
import { resolveResumeAttachment } from "../ai/resume-attachment";
import { findDuplicateApplication } from "../applications/submission.service";
import { executeAutoApplyForJob } from "../applications/portal-submitter";
import { sendAuthorizedRecruiterEmail } from "../gmail/gmail.service";
import { generateRecommendationsForUser } from "../recommendations/recommendation.service";
import {
  DEFAULT_USER_PREFERENCES,
  extractPublicRecruiterEmail,
  isPostedWithinLast24Hours,
  scoreDiscoveredJob,
  type UserDiscoveryPreferences,
} from "./matcher";
import {
  fetchAllAuthorizedSources,
  inferCountryFromLocation,
  resolveSourceHealth,
  type NormalizedDiscoveredJob,
  type SourceFetchResult,
  type SourceStatus,
} from "./sources";

export interface DiscoveryOptions {
  triggerType?: "MANUAL" | "SCHEDULED";
  autoQueue?: boolean;
  customBoards?: { provider: "lever" | "greenhouse"; token: string; name: string }[];
  sourceResultsOverride?: SourceFetchResult[];
}

export interface DiscoverySummary {
  runId: string;
  syncLogId: string;
  triggerType: "MANUAL" | "SCHEDULED";
  totalFetched: number;
  newJobsInserted: number;
  jobsUpdated: number;
  duplicatesSkipped: number;
  failedSources: number;
  durationMs: number;
  last24HoursCount: number;
  queuedApplications: number;
  autoSubmittedCount: number;
  recruiterEmailsSent: number;
  failedCount: number;
  sourceStatuses: SourceStatus[];
  createdAt: Date;
}

// Prevent overlapping concurrent syncs for the same user
const activeDiscoveryUsers = new Set<string>();

function buildDedupeSignature(title: string, companyName: string): string {
  return `${title.trim().toLowerCase()}::${companyName.trim().toLowerCase()}`;
}

function computeDescriptionFingerprint(
  title: string,
  description?: string | null
): string {
  const normalized = `${title.trim().toLowerCase()}::${(description ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 400)}`;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

async function getUserPreferences(
  userId: string,
  primaryResume?: {
    extractedSkills: string[];
    experienceYears: number | null;
  } | null
): Promise<UserDiscoveryPreferences> {
  const [profile, skills] = await Promise.all([
    prisma.userProfile.findUnique({ where: { userId } }),
    prisma.skill.findMany({ where: { userId } }),
  ]);

  const mergedSkills = Array.from(
    new Set([
      ...(primaryResume?.extractedSkills ?? []),
      ...skills.map((s) => s.name),
      ...DEFAULT_USER_PREFERENCES.skills,
    ])
  );

  return {
    ...DEFAULT_USER_PREFERENCES,
    ...(profile?.targetRole
      ? {
          roles: Array.from(
            new Set([profile.targetRole, ...DEFAULT_USER_PREFERENCES.roles])
          ),
        }
      : {}),
    skills: mergedSkills,
    ...((primaryResume?.experienceYears ?? profile?.experienceYears) != null
      ? {
          experienceYears: (primaryResume?.experienceYears ??
            profile?.experienceYears) as number,
        }
      : {}),
    ...(profile?.targetSalaryMin
      ? { expectedSalaryMinInr: profile.targetSalaryMin }
      : {}),
    ...(profile?.targetSalaryMax
      ? { expectedSalaryMaxInr: profile.targetSalaryMax }
      : {}),
  };
}

export async function runJobDiscoveryForUser(
  userId: string,
  options: DiscoveryOptions = {}
): Promise<DiscoverySummary> {
  const triggerType = options.triggerType ?? "MANUAL";

  if (activeDiscoveryUsers.has(userId)) {
    throw new AppError(
      "A job synchronization run is already in progress for this account.",
      409,
      "SYNC_ALREADY_RUNNING"
    );
  }

  activeDiscoveryUsers.add(userId);
  let syncLogId = "";
  const syncStartedAtMs = Date.now();

  try {
    const syncLog = await prisma.jobSyncLog.create({
      data: {
        userId,
        triggerType,
        status: "RUNNING",
        startedAt: new Date(),
      },
    });
    syncLogId = syncLog.id;
    const [user, settings, primaryResume, gmailConnection] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true },
      }),
      prisma.automationSetting.findUnique({ where: { userId } }),
      prisma.resume.findFirst({
        where: { userId, isPrimary: true },
        select: {
          id: true,
          fileName: true,
          fileType: true,
          storagePath: true,
          fileBytes: true,
          extractedText: true,
          summary: true,
          extractedSkills: true,
          experienceYears: true,
          experienceLabel: true,
        },
      }),
      prisma.gmailConnection.findUnique({
        where: { userId },
        select: { id: true },
      }),
    ]);

    const preferences = await getUserPreferences(userId, primaryResume);

    const sourceResults =
      options.sourceResultsOverride ??
      (await fetchAllAuthorizedSources(options.customBoards));

    const sourceStatuses = sourceResults.map((r) => r.status);
    const attemptNow = new Date();

    // Persist per-source health telemetry
    await Promise.all(
      sourceStatuses
        .filter((s) => Boolean(s?.sourceId && s?.sourceName))
        .map((s) => {
        const health = resolveSourceHealth(s);
        const isApiError = health === "API_ERROR";
        const isRateLimit = health === "RATE_LIMITED";
        const isSuccess = health === "ACTIVE" || health === "NO_RESULTS";
        const rejectedCount =
          s.rejectedCount ?? Math.max(0, s.fetchedCount - s.relevantCount);

        return prisma.jobSourceHealth
          .upsert({
            where: { sourceId: s.sourceId },
            create: {
              sourceId: s.sourceId,
              sourceName: s.sourceName,
              category: s.category,
              health,
              lastAttemptedSync: attemptNow,
              lastSuccessfulSync: isSuccess ? attemptNow : null,
              jobsFetched: s.fetchedCount,
              jobsAccepted: s.relevantCount,
              jobsRejected: rejectedCount,
              apiErrors: isApiError ? 1 : 0,
              rateLimitErrors: isRateLimit ? 1 : 0,
              lastHttpStatus: s.httpStatus ?? null,
              lastError: s.reason ?? null,
            },
            update: {
              sourceName: s.sourceName,
              category: s.category,
              health,
              lastAttemptedSync: attemptNow,
              ...(isSuccess ? { lastSuccessfulSync: attemptNow } : {}),
              jobsFetched: s.fetchedCount,
              jobsAccepted: s.relevantCount,
              jobsRejected: rejectedCount,
              ...(isApiError ? { apiErrors: { increment: 1 } } : {}),
              ...(isRateLimit ? { rateLimitErrors: { increment: 1 } } : {}),
              lastHttpStatus: s.httpStatus ?? null,
              lastError: s.reason ?? null,
            },
          })
          .catch(() => undefined);
      })
    );
    // Prioritize jobs posted within the last 24 hours by sorting newest first
    const candidateJobs: NormalizedDiscoveredJob[] = sourceResults
      .flatMap((r) => r.jobs)
      .sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());

  // Load existing jobs for this user to prevent duplicates across sources and refreshes
  const existingJobs = await prisma.job.findMany({
    where: { userId },
    select: {
      id: true,
      source: true,
      externalId: true,
      sourceUrl: true,
      title: true,
      descriptionFingerprint: true,
      company: { select: { name: true } },
    },
  });

    const seenExternal = new Map<string, { id: string; fp: string | null }>();
    const seenUrls = new Map<string, { id: string; fp: string | null }>();
    const seenSignatures = new Set<string>();
    const seenFingerprints = new Set<string>();

    for (const job of existingJobs) {
      const fp = job.descriptionFingerprint ?? null;
      if (job.externalId) {
        seenExternal.set(`${job.source}::${job.externalId}`, { id: job.id, fp });
      }
      if (job.sourceUrl) {
        seenUrls.set(job.sourceUrl.trim().toLowerCase(), { id: job.id, fp });
      }
      seenSignatures.add(buildDedupeSignature(job.title, job.company.name));
      if (fp) {
        seenFingerprints.add(fp);
      }
    }

  let newJobsInserted = 0;
  let jobsUpdated = 0;
  let duplicatesSkipped = 0;
  let last24HoursCount = 0;

  const insertedCandidates: Array<{
    jobId: string;
    title: string;
    companyName: string;
    location: string;
    sourceUrl: string;
    description: string;
    recruiterEmail: string | null;
    matchScore: number;
    matchedSkills: string[];
    missingSkills: string[];
  }> = [];

  for (const candidate of candidateJobs) {
    const extKey = `${candidate.source}::${candidate.externalId}`;
    const urlKey = candidate.sourceUrl.trim().toLowerCase();
    const sigKey = buildDedupeSignature(candidate.title, candidate.companyName);
    const descFp = computeDescriptionFingerprint(
      candidate.title,
      candidate.description
    );

    const existingRef = seenExternal.get(extKey) ?? seenUrls.get(urlKey);
    if (existingRef) {
      if (existingRef.fp && existingRef.fp !== descFp) {
        await prisma.job.update({
          where: { id: existingRef.id },
          data: {
            description: candidate.description,
            descriptionFingerprint: descFp,
            skills: candidate.skills,
            salaryDisplay: candidate.salaryDisplay,
          },
        });
        jobsUpdated += 1;
        seenFingerprints.add(descFp);
      } else {
        duplicatesSkipped += 1;
      }
      continue;
    }

    if (seenSignatures.has(sigKey) || seenFingerprints.has(descFp)) {
      duplicatesSkipped += 1;
      continue;
    }

    seenExternal.set(extKey, { id: extKey, fp: descFp });
    seenUrls.set(urlKey, { id: urlKey, fp: descFp });
    seenSignatures.add(sigKey);
    seenFingerprints.add(descFp);

    const match = scoreDiscoveredJob({
      title: candidate.title,
      location: candidate.location,
      workMode: candidate.workMode,
      skills: candidate.skills,
      experienceMinYears: candidate.experienceMinYears ?? null,
      salaryMin: candidate.salaryMin,
      salaryMax: candidate.salaryMax,
      preferences,
    });

    const recruiterEmail = extractPublicRecruiterEmail(
      candidate.description,
      candidate.companyWebsite
    );

    if (isPostedWithinLast24Hours(candidate.postedAt)) {
      last24HoursCount += 1;
    }

    const createdJob = await prisma.$transaction(async (tx) => {
      const company = await tx.company.upsert({
        where: { name: candidate.companyName },
        update: {
          ...(candidate.companyWebsite
            ? { website: candidate.companyWebsite }
            : {}),
        },
        create: {
          name: candidate.companyName,
          website: candidate.companyWebsite,
        },
      });

      const job = await tx.job.create({
        data: {
          userId,
          companyId: company.id,
          externalId: candidate.externalId,
          title: candidate.title,
          location: candidate.location,
          country:
            candidate.country ?? inferCountryFromLocation(candidate.location),
          workMode: candidate.workMode,
          employmentType: candidate.employmentType,
          experienceRequired: candidate.experienceRequired,
          experienceMinYears: candidate.experienceMinYears,
          salaryMin: candidate.salaryMin,
          salaryMax: candidate.salaryMax,
          salaryDisplay: candidate.salaryDisplay,
          skills: candidate.skills,
          source: candidate.source,
          sourceUrl: candidate.sourceUrl,
          recruiterEmail,
          description: candidate.description,
          descriptionFingerprint: descFp,
          status: "NEW",
          postedAt: candidate.postedAt,
        },
      });

      await tx.jobMatch.create({
        data: {
          userId,
          jobId: job.id,
          resumeId: primaryResume?.id,
          matchScore: match.matchScore,
          matchedSkills: match.matchedSkills,
          missingSkills: match.missingSkills,
          eligibilityStatus: match.eligible ? "ELIGIBLE" : "INELIGIBLE",
          experienceCompatible: match.experienceCompatible,
          notes: match.matchExplanation,
        },
      });

      if (primaryResume?.id && match.matchedSkills.length > 0) {
        await tx.tailoredResume.upsert({
          where: { userId_jobId: { userId, jobId: job.id } },
          update: {
            highlightedSkills: match.matchedSkills,
          },
          create: {
            userId,
            resumeId: primaryResume.id,
            jobId: job.id,
            tailoredSummary:
              primaryResume.summary ??
              `Verified profile & resume matched for ${candidate.title} (${match.matchedSkills.join(", ")})`,
            highlightedSkills: match.matchedSkills,
          },
        });
      }

      return job;
    });

    newJobsInserted += 1;
    insertedCandidates.push({
      jobId: createdJob.id,
      title: candidate.title,
      companyName: candidate.companyName,
      location: candidate.location,
      sourceUrl: candidate.sourceUrl,
      description: candidate.description,
      recruiterEmail,
      matchScore: match.matchScore,
      matchedSkills: match.matchedSkills,
      missingSkills: match.missingSkills,
    });
  }

  let queuedApplications = 0;
  let autoSubmittedCount = 0;
  let recruiterEmailsSent = 0;
  let failedCount = 0;

  const shouldAutoQueue =
    options.autoQueue ??
    Boolean(
      triggerType === "SCHEDULED" ||
        settings?.autoDiscoverJobs ||
        settings?.autoTailorResume
    );

  if (shouldAutoQueue && insertedCandidates.length > 0) {
    const timezone = normalizeTimezone(
      settings?.timezone,
      env.APP_TIMEZONE || "Asia/Kolkata"
    );
    const minMatchScore = Math.max(60, settings?.minMatchScore ?? 75);
    const dailyLimit = settings?.dailyApplicationLimit ?? 10;
    const autoApplyEnabled = Boolean(settings?.autoApplyEnabled);
    const requireApproval = autoApplyEnabled
      ? false
      : (settings?.requireApprovalBeforeApply ?? true);
    const dayStart = getStartOfDayInTimezone(timezone);

    const todayActionsCount = await prisma.application.count({
      where: {
        userId,
        createdAt: { gte: dayStart },
        status: { not: ApplicationStatus.FAILED },
      },
    });

    let remainingQuota = Math.max(0, dailyLimit - todayActionsCount);
    const resumeAttachment = await resolveResumeAttachment(primaryResume);

    const eligible = insertedCandidates
      .filter((c) => c.matchScore >= minMatchScore)
      .sort((a, b) => b.matchScore - a.matchScore);

    for (const item of eligible) {
      if (remainingQuota <= 0) break;

      const duplicate = await findDuplicateApplication(userId, {
        jobId: item.jobId,
        jobUrl: item.sourceUrl,
        companyName: item.companyName,
        jobTitle: item.title,
      });
      if (duplicate) continue;

      if (
        autoApplyEnabled &&
        !(item.recruiterEmail && gmailConnection)
      ) {
        try {
          const portalResult = await executeAutoApplyForJob({
            userId,
            jobId: item.jobId,
            matchScore: item.matchScore,
            matchedSkills: item.matchedSkills,
            missingSkills: item.missingSkills,
          });
          queuedApplications += 1;
          remainingQuota -= 1;
          if (portalResult.submitted) {
            autoSubmittedCount += 1;
          } else if (portalResult.status === ApplicationStatus.FAILED) {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
        continue;
      }

      const candidateName = user?.fullName ?? "Candidate";
      const resumeSkills =
        primaryResume?.extractedSkills ?? preferences.skills;
      const experienceLabel =
        primaryResume?.experienceLabel ?? `${preferences.experienceYears}+ years`;

      const [materials, outreach] = await Promise.all([
        generateCoverLetterAndAnswers({
          candidateName,
          resumeText:
            primaryResume?.extractedText ?? primaryResume?.summary ?? "",
          resumeSkills,
          experienceLabel,
          jobTitle: item.title,
          companyName: item.companyName,
          jobLocation: item.location,
          jobDescription: item.description,
          matchedSkills: item.matchedSkills,
          missingSkills: item.missingSkills,
        }),
        generateRecruiterOutreachEmail({
          candidateName,
          resumeSkills,
          experienceLabel,
          jobTitle: item.title,
          companyName: item.companyName,
          jobLocation: item.location,
          matchedSkills: item.matchedSkills,
          hasAttachment: Boolean(resumeAttachment),
        }),
      ]);

      const initialStatus = requireApproval
        ? ApplicationStatus.PENDING_APPROVAL
        : ApplicationStatus.READY_TO_APPLY;

      const queuedApp = await prisma.$transaction(async (tx) => {
        const app = await tx.application.create({
          data: {
            userId,
            jobId: item.jobId,
            resumeId: primaryResume?.id,
            companyName: item.companyName,
            jobTitle: item.title,
            jobUrl: item.sourceUrl,
            recruiterEmail: item.recruiterEmail,
            outreachSubject: outreach.subject,
            outreachBody: outreach.body,
            status: initialStatus,
            employerResponse: requireApproval
              ? `Queued (${item.matchScore}% match) — awaiting approval${item.recruiterEmail ? ` (HR: ${item.recruiterEmail})` : ""}`
              : item.recruiterEmail
                ? `Preparing recruiter outreach to ${item.recruiterEmail}`
                : `Queued (${item.matchScore}% match) — ready for permitted browser application`,
            coverLetter: materials.coverLetter,
            screeningAnswers:
              materials.commonAnswers as unknown as Prisma.InputJsonValue,
            notes: item.recruiterEmail
              ? `Public recruiter email: ${item.recruiterEmail}\nOutreach Subject: ${outreach.subject}\n\n${outreach.body}`
              : `Outreach Draft Subject: ${outreach.subject}\n\n${outreach.body}`,
            approvedByUser: !requireApproval,
            approvedAt: !requireApproval ? new Date() : null,
            submissionConfirmed: false,
          },
        });

        await tx.applicationLog.create({
          data: {
            userId,
            applicationId: app.id,
            category: "APPLICATION",
            title: `Auto-queued ${item.title} at ${item.companyName} (${item.matchScore}% match)`,
            description: requireApproval
              ? "Prepared tailored cover letter, form answers, and recruiter email; awaiting manual approval."
              : "Prepared tailored materials and entered automated execution queue.",
            status: requireApproval ? "ATTENTION" : "ACTIVE",
          },
        });

        return app;
      });

      queuedApplications += 1;
      remainingQuota -= 1;

      if (!requireApproval && item.recruiterEmail && gmailConnection) {
        try {
          await sendAuthorizedRecruiterEmail({
            userId,
            applicationId: queuedApp.id,
            to: item.recruiterEmail,
            subject: outreach.subject,
            bodyText: outreach.body,
            attachment: resumeAttachment,
          });

          const now = new Date();
          await prisma.$transaction(async (tx) => {
            await tx.application.update({
              where: { id: queuedApp.id },
              data: {
                status: ApplicationStatus.APPLIED,
                submissionChannel: "AUTHORIZED_API",
                submissionConfirmed: true,
                submissionConfirmedAt: now,
                appliedAt: now,
                employerResponse: `Recruiter email sent to ${item.recruiterEmail}${resumeAttachment ? ` (${resumeAttachment.filename} attached)` : ""}`,
              },
            });

            await tx.job.update({
              where: { id: item.jobId },
              data: { status: "APPLIED" },
            });

            await tx.applicationLog.create({
              data: {
                userId,
                applicationId: queuedApp.id,
                category: "APPLICATION",
                title: `Sent recruiter email & applied to ${item.companyName}`,
                description: `Delivered "${outreach.subject}" to ${item.recruiterEmail}${resumeAttachment ? ` with attached ${resumeAttachment.filename}` : ""}.`,
                status: "COMPLETED",
              },
            });
          });

          autoSubmittedCount += 1;
          recruiterEmailsSent += 1;
        } catch (err) {
          const reason =
            err instanceof Error
              ? err.message
              : "Failed to send authorized recruiter email";
          failedCount += 1;

          await prisma.$transaction(async (tx) => {
            await tx.application.update({
              where: { id: queuedApp.id },
              data: {
                status: ApplicationStatus.FAILED,
                submissionConfirmed: false,
                failureReason: reason,
                employerResponse: "Recruiter outreach failed",
              },
            });

            await tx.applicationLog.create({
              data: {
                userId,
                applicationId: queuedApp.id,
                category: "APPLICATION",
                title: `Recruiter email failed for ${item.companyName}`,
                description: reason,
                status: "ATTENTION",
              },
            });
          });
        }
      }
    }
  }

  const run = await prisma.$transaction(async (tx) => {
    const savedRun = await tx.discoveryRun.create({
      data: {
        userId,
        triggerType,
        totalFetched: candidateJobs.length,
        newJobsInserted,
        duplicatesSkipped,
        last24HoursCount,
        queuedApplications,
        autoSubmittedCount,
        recruiterEmailsSent,
        failedCount,
        sourceStatuses: sourceStatuses as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.applicationLog.create({
      data: {
        userId,
        category: "DISCOVERY",
        title: `${triggerType === "MANUAL" ? "Manual" : "Scheduled 30-min"} job sync completed`,
        description: `Inserted ${newJobsInserted} new jobs (${last24HoursCount} in 24h), skipped ${duplicatesSkipped} duplicates, queued ${queuedApplications} matches, sent ${recruiterEmailsSent} recruiter emails.`,
        status:
          failedCount > 0 || newJobsInserted > 0 ? "ATTENTION" : "COMPLETED",
      },
    });

    if (newJobsInserted > 0 || recruiterEmailsSent > 0) {
      await tx.notification.create({
        data: {
          userId,
          title:
            recruiterEmailsSent > 0
              ? `${newJobsInserted} new jobs · ${recruiterEmailsSent} recruiter emails sent`
              : `${newJobsInserted} new matching jobs discovered`,
          description:
            queuedApplications > 0
              ? `${queuedApplications} eligible job(s) added to your application queue.`
              : last24HoursCount > 0
                ? `${last24HoursCount} posted within the last 24 hours.`
                : "Saved to your Jobs board with duplicates filtered out.",
          href: queuedApplications > 0 ? "/applications" : "/jobs",
        },
      });
    }

    return savedRun;
  });

  const durationMs = Date.now() - syncStartedAtMs;
  const failedSources = sourceStatuses.filter(
    (s) => s.status === "unavailable"
  ).length;

  await prisma.jobSyncLog.update({
    where: { id: syncLogId },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      jobsFetched: candidateJobs.length,
      newJobsInserted,
      jobsUpdated,
      duplicatesSkipped,
      failedSources,
      durationMs,
      sourceBreakdown: sourceStatuses as unknown as Prisma.InputJsonValue,
    },
  });

  await generateRecommendationsForUser(userId).catch(() => undefined);

  return {
    runId: run.id,
    syncLogId,
    triggerType,
    totalFetched: run.totalFetched,
    newJobsInserted: run.newJobsInserted,
    jobsUpdated,
    duplicatesSkipped: run.duplicatesSkipped,
    failedSources,
    durationMs,
    last24HoursCount: run.last24HoursCount,
    queuedApplications: run.queuedApplications,
    autoSubmittedCount: run.autoSubmittedCount,
    recruiterEmailsSent: run.recruiterEmailsSent,
    failedCount: run.failedCount,
    sourceStatuses,
    createdAt: run.createdAt,
  };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (syncLogId) {
      await prisma.jobSyncLog
        .update({
          where: { id: syncLogId },
          data: {
            status: "FAILED",
            completedAt: new Date(),
            errors: errMsg.slice(0, 1000),
          },
        })
        .catch(() => undefined);
    }
    throw err;
  } finally {
    activeDiscoveryUsers.delete(userId);
  }
}
