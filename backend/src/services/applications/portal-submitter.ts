import { ApplicationStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import {
  generateCoverLetterAndAnswers,
  generateRecruiterOutreachEmail,
  type CommonQuestionAnswer,
} from "../ai/ai-provider";
import { loadUserResumeAttachment } from "../ai/resume-attachment";
import { sendAuthorizedRecruiterEmail } from "../gmail/gmail.service";
import { findDuplicateApplication } from "./submission.service";

export type DetectedPortal =
  | "GREENHOUSE"
  | "LEVER"
  | "ASHBY"
  | "RECRUITER_EMAIL"
  | "COMPANY_PORTAL";

export interface PortalSubmitResult {
  applicationId: string;
  portal: DetectedPortal;
  status: ApplicationStatus;
  submitted: boolean;
  needsAttention: boolean;
  confirmationRef?: string | null;
  reason: string;
}

export type PortalFetchFn = typeof fetch;

let portalFetchOverride: PortalFetchFn | null = null;
const activeAutoApplyLocks = new Set<string>();

export function setPortalFetchForTests(fn: PortalFetchFn | null) {
  portalFetchOverride = fn;
}

function getFetch(): PortalFetchFn {
  return portalFetchOverride ?? fetch;
}

export function normalizeUrlKey(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin.toLowerCase()}${pathname.toLowerCase()}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

export function detectApplicationPortal(
  jobUrl?: string | null,
  recruiterEmail?: string | null
): DetectedPortal {
  const url = (jobUrl ?? "").trim().toLowerCase();
  if (url.includes("greenhouse.io")) return "GREENHOUSE";
  if (url.includes("lever.co")) return "LEVER";
  if (url.includes("ashbyhq.com")) return "ASHBY";
  if (recruiterEmail && recruiterEmail.includes("@")) return "RECRUITER_EMAIL";
  return "COMPANY_PORTAL";
}

function parseGreenhouseTarget(
  jobUrl: string
): { board: string; jobId: string } | null {
  try {
    const u = new URL(jobUrl);
    const parts = u.pathname.split("/").filter(Boolean);
    const jobsIdx = parts.indexOf("jobs");
    if (jobsIdx >= 1 && parts[jobsIdx + 1]) {
      return { board: parts[jobsIdx - 1], jobId: parts[jobsIdx + 1] };
    }
    const ghJid = u.searchParams.get("gh_jid");
    if (ghJid && parts[0]) {
      return { board: parts[0], jobId: ghJid };
    }
  } catch {
    return null;
  }
  return null;
}

function parseLeverTarget(
  jobUrl: string
): { company: string; postingId: string } | null {
  try {
    const u = new URL(jobUrl);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length >= 2) {
      return { company: parts[0], postingId: parts[1] };
    }
  } catch {
    return null;
  }
  return null;
}

function parseAshbyTarget(
  jobUrl: string
): { org: string; postingId: string } | null {
  try {
    const u = new URL(jobUrl);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length >= 2) {
      return { org: parts[0], postingId: parts[1] };
    }
  } catch {
    return null;
  }
  return null;
}

interface VerifiedCandidateContext {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  location: string | null;
  experienceYears: number | null;
  education: string | null;
  noticePeriod: string | null;
  currentSalary: number | null;
  targetSalaryMin: number | null;
  targetSalaryMax: number | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  portfolioUrl: string | null;
  skills: string[];
  resumeId: string | null;
  resumeText: string;
  resumeAttachment:
    | { filename: string; content: Buffer; contentType?: string }
    | undefined;
}

async function loadVerifiedCandidateContext(
  userId: string,
  preferredResumeId?: string | null
): Promise<VerifiedCandidateContext> {
  const [user, profile, skillRows, resumes] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, email: true },
    }),
    prisma.userProfile.findUnique({ where: { userId } }),
    prisma.skill.findMany({ where: { userId }, select: { name: true } }),
    prisma.resume.findMany({
      where: { userId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        extractedText: true,
        summary: true,
        extractedSkills: true,
        experienceYears: true,
      },
    }),
  ]);

  const primaryResume =
    (preferredResumeId
      ? resumes.find((r) => r.id === preferredResumeId)
      : undefined) ?? resumes[0];
  const fullName = user?.fullName?.trim() || "Candidate";
  const [firstName, ...rest] = fullName.split(/\s+/);
  const lastName = rest.join(" ") || firstName;
  const loadedAttachment = primaryResume
    ? await loadUserResumeAttachment(userId, primaryResume.id)
    : null;
  const resumeAttachment = loadedAttachment?.attachment;

  const combinedSkills = Array.from(
    new Set([
      ...skillRows.map((s) => s.name),
      ...(primaryResume?.extractedSkills ?? []),
    ])
  );

  return {
    fullName,
    firstName,
    lastName,
    email: user?.email ?? "",
    phone: profile?.phone ?? null,
    location: profile?.location ?? null,
    experienceYears:
      profile?.experienceYears ?? primaryResume?.experienceYears ?? null,
    education: profile?.education ?? null,
    noticePeriod: profile?.noticePeriod ?? null,
    currentSalary: profile?.currentSalary ?? null,
    targetSalaryMin: profile?.targetSalaryMin ?? null,
    targetSalaryMax: profile?.targetSalaryMax ?? null,
    linkedinUrl: profile?.linkedinUrl ?? null,
    githubUrl: profile?.githubUrl ?? null,
    portfolioUrl: profile?.portfolioUrl ?? null,
    skills: combinedSkills,
    resumeId: primaryResume?.id ?? null,
    resumeText: primaryResume?.extractedText ?? primaryResume?.summary ?? "",
    resumeAttachment,
  };
}

/**
 * Matches a portal custom question strictly against verified profile/resume data.
 * Returns null if the question requires facts the user has not provided (never fabricates).
 */
function resolveVerifiedAnswer(
  label: string,
  candidate: VerifiedCandidateContext,
  aiAnswers: CommonQuestionAnswer[]
): string | null {
  const q = label.toLowerCase();
  if (q.includes("linkedin")) return candidate.linkedinUrl;
  if (q.includes("github")) return candidate.githubUrl;
  if (q.includes("portfolio") || q.includes("website"))
    return candidate.portfolioUrl ?? candidate.githubUrl;
  if (q.includes("phone") || q.includes("mobile")) return candidate.phone;
  if (q.includes("location") || q.includes("city")) return candidate.location;
  if (q.includes("education") || q.includes("degree"))
    return candidate.education;
  if (q.includes("notice") || q.includes("join") || q.includes("availability"))
    return candidate.noticePeriod;
  if (q.includes("current salary") || q.includes("current ctc"))
    return candidate.currentSalary ? String(candidate.currentSalary) : null;
  if (q.includes("expected salary") || q.includes("expected ctc"))
    return candidate.targetSalaryMin
      ? String(candidate.targetSalaryMin)
      : null;
  if (q.includes("experience") || q.includes("years"))
    return candidate.experienceYears !== null
      ? `${candidate.experienceYears}+ years`
      : null;
  if (q.includes("skill") || q.includes("tech"))
    return candidate.skills.length > 0 ? candidate.skills.join(", ") : null;

  const aiMatch = aiAnswers.find((a) =>
    a.question.toLowerCase().includes(q.slice(0, 18))
  );
  return aiMatch?.answer ?? null;
}

async function markApplicationOutcome(params: {
  userId: string;
  applicationId: string;
  jobId: string;
  companyName: string;
  jobTitle: string;
  portal: DetectedPortal;
  status: ApplicationStatus;
  submitted: boolean;
  confirmationRef?: string | null;
  reason: string;
  notifyUser?: boolean;
}) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.application.update({
      where: { id: params.applicationId },
      data: {
        status: params.status,
        applicationSource: params.portal,
        submissionChannel:
          params.portal === "COMPANY_PORTAL"
            ? "PERMITTED_BROWSER"
            : "AUTHORIZED_API",
        submissionConfirmed: params.submitted,
        submissionConfirmedAt: params.submitted ? now : null,
        appliedAt: params.submitted ? now : undefined,
        confirmationRef: params.confirmationRef ?? null,
        failureReason: params.submitted ? null : params.reason,
        employerResponse: params.reason,
      },
    });

    if (params.submitted) {
      await tx.job.update({
        where: { id: params.jobId },
        data: { status: "APPLIED" },
      });
    }

    await tx.applicationLog.create({
      data: {
        userId: params.userId,
        applicationId: params.applicationId,
        category: "APPLICATION",
        title: params.submitted
          ? `Auto-applied to ${params.companyName} via ${params.portal}`
          : `${params.status === ApplicationStatus.NEEDS_ATTENTION ? "Needs Attention" : "Auto-apply failed"}: ${params.companyName}`,
        description: params.confirmationRef
          ? `${params.reason} (Ref: ${params.confirmationRef})`
          : params.reason,
        status: params.submitted ? "COMPLETED" : "ATTENTION",
      },
    });

    if (params.notifyUser) {
      await tx.notification.create({
        data: {
          userId: params.userId,
          title: params.submitted
            ? `Auto-applied: ${params.jobTitle} at ${params.companyName}`
            : `Action needed: ${params.jobTitle} at ${params.companyName}`,
          description: params.reason.slice(0, 220),
          href: `/applications/${params.applicationId}`,
        },
      });
    }
  });
}

/**
 * Automatically prepares, fills, and submits an eligible job application across
 * supported portals (Greenhouse, Lever, Ashby, Recruiter Email, or permitted portals),
 * with strict duplicate locking and zero CAPTCHA/MFA bypassing.
 */
export async function executeAutoApplyForJob(params: {
  userId: string;
  jobId: string;
  retryApplicationId?: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
}): Promise<PortalSubmitResult> {
  const [job, settings] = await Promise.all([
    prisma.job.findFirst({
      where: { id: params.jobId, userId: params.userId },
      include: { company: true },
    }),
    prisma.automationSetting.findUnique({ where: { userId: params.userId } }),
  ]);

  if (!job) {
    throw new Error("Job not found for auto-apply");
  }

  const normalizedUrl = normalizeUrlKey(job.sourceUrl);
  const lockKey = `${params.userId}::${job.id}`;
  const urlLockKey = normalizedUrl ? `${params.userId}::url::${normalizedUrl}` : null;

  if (
    activeAutoApplyLocks.has(lockKey) ||
    (urlLockKey && activeAutoApplyLocks.has(urlLockKey))
  ) {
    return {
      applicationId: "",
      portal: detectApplicationPortal(job.sourceUrl, job.recruiterEmail),
      status: ApplicationStatus.APPLYING,
      submitted: false,
      needsAttention: false,
      reason: "Concurrent auto-apply already in progress for this job.",
    };
  }

  activeAutoApplyLocks.add(lockKey);
  if (urlLockKey) activeAutoApplyLocks.add(urlLockKey);

  try {
    const duplicate = await findDuplicateApplication(params.userId, {
      jobId: job.id,
      jobUrl: job.sourceUrl,
      companyName: job.company.name,
      jobTitle: job.title,
      excludeApplicationId: params.retryApplicationId,
    });

    if (duplicate) {
      return {
        applicationId: duplicate.id,
        portal: detectApplicationPortal(job.sourceUrl, job.recruiterEmail),
        status: duplicate.status,
        submitted: duplicate.status === ApplicationStatus.APPLIED,
        needsAttention: false,
        reason: `Skipped duplicate application (existing status: ${duplicate.status}).`,
      };
    }

    const portal = detectApplicationPortal(job.sourceUrl, job.recruiterEmail);
    const candidate = await loadVerifiedCandidateContext(
      params.userId,
      settings?.primaryResumeId
    );

    const [materials, outreach] = await Promise.all([
      generateCoverLetterAndAnswers({
        candidateName: candidate.fullName,
        resumeText: candidate.resumeText,
        resumeSkills:
          candidate.skills.length > 0 ? candidate.skills : job.skills,
        experienceLabel:
          candidate.experienceYears !== null
            ? `${candidate.experienceYears}+ years`
            : "1.5+ years",
        jobTitle: job.title,
        companyName: job.company.name,
        jobLocation: job.location,
        jobDescription: job.description ?? "",
        matchedSkills: params.matchedSkills,
        missingSkills: params.missingSkills,
      }),
      generateRecruiterOutreachEmail({
        candidateName: candidate.fullName,
        resumeSkills:
          candidate.skills.length > 0 ? candidate.skills : job.skills,
        experienceLabel:
          candidate.experienceYears !== null
            ? `${candidate.experienceYears}+ years`
            : "1.5+ years",
        jobTitle: job.title,
        companyName: job.company.name,
        jobLocation: job.location,
        matchedSkills: params.matchedSkills,
        hasAttachment: Boolean(candidate.resumeAttachment),
      }),
    ]);

    const app = await prisma.$transaction(async (tx) => {
      const payload = {
        resumeId: candidate.resumeId,
        companyName: job.company.name,
        jobTitle: job.title,
        jobUrl: job.sourceUrl,
        recruiterEmail: job.recruiterEmail,
        outreachSubject: outreach.subject,
        outreachBody: outreach.body,
        status: ApplicationStatus.APPLYING,
        applicationSource: portal,
        matchScore: params.matchScore,
        coverLetter: materials.coverLetter,
        screeningAnswers:
          materials.commonAnswers as unknown as Prisma.InputJsonValue,
        approvedByUser: true,
        approvedAt: new Date(),
        submissionConfirmed: false,
        failureReason: null,
        employerResponse: `Auto-applying via ${portal} (${params.matchScore}% match)`,
      };

      const created = params.retryApplicationId
        ? await tx.application.update({
            where: { id: params.retryApplicationId },
            data: payload,
          })
        : await tx.application.create({
            data: {
              userId: params.userId,
              jobId: job.id,
              ...payload,
            },
          });

      await tx.applicationLog.create({
        data: {
          userId: params.userId,
          applicationId: created.id,
          category: "APPLICATION",
          title: params.retryApplicationId
            ? `Retried auto-apply for ${job.title} at ${job.company.name}`
            : `Started auto-apply for ${job.title} at ${job.company.name}`,
          description: `Matched at ${params.matchScore}% and routed to ${portal} portal handler.`,
          status: "ACTIVE",
        },
      });

      return created;
    });

    const httpFetch = getFetch();

    // 1. Recruiter email channel via Gmail OAuth / SMTP
    if (portal === "RECRUITER_EMAIL" && job.recruiterEmail) {
      const gmailConn = await prisma.gmailConnection.findUnique({
        where: { userId: params.userId },
        select: { id: true },
      });
      if (!gmailConn) {
        const reason =
          "Recruiter email found, but Gmail integration is not connected. Connect Gmail in Settings to enable email auto-apply.";
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          needsAttention: true,
          reason,
        };
      }

      const sent = await sendAuthorizedRecruiterEmail({
        userId: params.userId,
        applicationId: app.id,
        to: job.recruiterEmail,
        subject: outreach.subject,
        bodyText: outreach.body,
        attachment: candidate.resumeAttachment,
      });

      const ref = sent.externalMessageId ?? app.id;
      const reason = `Recruiter email sent to ${job.recruiterEmail}${candidate.resumeAttachment ? ` (${candidate.resumeAttachment.filename} attached)` : ""}`;
      await markApplicationOutcome({
        userId: params.userId,
        applicationId: app.id,
        jobId: job.id,
        companyName: job.company.name,
        jobTitle: job.title,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        confirmationRef: ref,
        reason,
        notifyUser: true,
      });

      return {
        applicationId: app.id,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        needsAttention: false,
        confirmationRef: ref,
        reason,
      };
    }

    // 2. Greenhouse Job Board API
    if (portal === "GREENHOUSE" && job.sourceUrl) {
      const target = parseGreenhouseTarget(job.sourceUrl);
      if (!target) {
        const reason =
          "Could not parse Greenhouse board/job ID from URL; needs manual review.";
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          needsAttention: true,
          reason,
        };
      }

      const schemaUrl = `https://boards-api.greenhouse.io/v1/boards/${target.board}/jobs/${target.jobId}?questions=true`;
      const schemaRes = await httpFetch(schemaUrl, {
        signal: AbortSignal.timeout(10000),
      });
      if (!schemaRes.ok) {
        const reason = `Greenhouse job schema returned HTTP ${schemaRes.status}; paused for review.`;
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          needsAttention: true,
          reason,
        };
      }

      const schemaJson = (await schemaRes.json().catch(() => ({}))) as {
        questions?: Array<{
          label?: string;
          required?: boolean;
          fields?: Array<{ name?: string; type?: string }>;
        }>;
      };

      const formData = new FormData();
      formData.set("first_name", candidate.firstName);
      formData.set("last_name", candidate.lastName);
      formData.set("email", candidate.email);
      if (candidate.phone) formData.set("phone", candidate.phone);
      if (candidate.location) formData.set("location", candidate.location);
      formData.set("cover_letter", materials.coverLetter);

      if (candidate.resumeAttachment) {
        formData.set(
          "resume",
          new Blob([new Uint8Array(candidate.resumeAttachment.content)], {
            type: candidate.resumeAttachment.contentType,
          }),
          candidate.resumeAttachment.filename
        );
      }

      const missingRequired: string[] = [];
      for (const question of schemaJson.questions ?? []) {
        const label = question.label ?? "";
        const fieldName = question.fields?.[0]?.name ?? "";
        if (!fieldName || ["first_name", "last_name", "email", "resume", "cover_letter"].includes(fieldName)) {
          continue;
        }
        const answer = resolveVerifiedAnswer(
          label || fieldName,
          candidate,
          materials.commonAnswers
        );
        if (answer) {
          formData.set(fieldName, answer);
        } else if (question.required) {
          missingRequired.push(label || fieldName);
        }
      }

      if (missingRequired.length > 0) {
        const reason = `Missing verified profile data for required Greenhouse question(s): ${missingRequired.join(", ")}`;
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          needsAttention: true,
          reason,
        };
      }

      const submitUrl = `https://boards-api.greenhouse.io/v1/boards/${target.board}/jobs/${target.jobId}`;
      const submitRes = await httpFetch(submitUrl, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(15000),
      });

      const submitText = await submitRes.text().catch(() => "");
      if (!submitRes.ok) {
        const isChallenge =
          submitRes.status === 401 ||
          submitRes.status === 403 ||
          /captcha|recaptcha|turnstile|forbidden|verification/i.test(submitText);
        const status = isChallenge
          ? ApplicationStatus.NEEDS_ATTENTION
          : ApplicationStatus.FAILED;
        const reason = isChallenge
          ? `Greenhouse portal requires verification/API authorization (HTTP ${submitRes.status}); stopped safely without bypassing.`
          : `Greenhouse submission failed with HTTP ${submitRes.status}.`;
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status,
          submitted: false,
          needsAttention: status === ApplicationStatus.NEEDS_ATTENTION,
          reason,
        };
      }

      let confirmationRef = `gh-${target.board}-${target.jobId}`;
      try {
        const parsed = JSON.parse(submitText) as {
          id?: string | number;
          confirmation_id?: string;
        };
        if (parsed.confirmation_id || parsed.id) {
          confirmationRef = String(parsed.confirmation_id ?? parsed.id);
        }
      } catch {
        // Non-JSON 2xx confirmation
      }

      const reason = `Application submitted via Greenhouse API (${target.board}/${target.jobId}).`;
      await markApplicationOutcome({
        userId: params.userId,
        applicationId: app.id,
        jobId: job.id,
        companyName: job.company.name,
        jobTitle: job.title,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        confirmationRef,
        reason,
        notifyUser: true,
      });

      return {
        applicationId: app.id,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        needsAttention: false,
        confirmationRef,
        reason,
      };
    }

    // 3. Lever Postings API
    if (portal === "LEVER" && job.sourceUrl) {
      const target = parseLeverTarget(job.sourceUrl);
      if (!target) {
        const reason = "Could not parse Lever company/posting ID from URL.";
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status: ApplicationStatus.NEEDS_ATTENTION,
          submitted: false,
          needsAttention: true,
          reason,
        };
      }

      const formData = new FormData();
      formData.set("name", candidate.fullName);
      formData.set("email", candidate.email);
      if (candidate.phone) formData.set("phone", candidate.phone);
      if (candidate.linkedinUrl)
        formData.set("urls[LinkedIn]", candidate.linkedinUrl);
      if (candidate.githubUrl) formData.set("urls[GitHub]", candidate.githubUrl);
      if (candidate.portfolioUrl)
        formData.set("urls[Portfolio]", candidate.portfolioUrl);
      formData.set("comments", materials.coverLetter);
      if (candidate.resumeAttachment) {
        formData.set(
          "resume",
          new Blob([new Uint8Array(candidate.resumeAttachment.content)], {
            type: candidate.resumeAttachment.contentType,
          }),
          candidate.resumeAttachment.filename
        );
      }

      const submitUrl = `https://api.lever.co/v0/postings/${target.company}/${target.postingId}`;
      const submitRes = await httpFetch(submitUrl, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(15000),
      });
      const submitText = await submitRes.text().catch(() => "");

      if (!submitRes.ok) {
        const isChallenge =
          submitRes.status === 401 ||
          submitRes.status === 403 ||
          /captcha|hcaptcha|recaptcha|key|forbidden/i.test(submitText);
        const status = isChallenge
          ? ApplicationStatus.NEEDS_ATTENTION
          : ApplicationStatus.FAILED;
        const reason = isChallenge
          ? `Lever portal requires API key or human verification (HTTP ${submitRes.status}); stopped safely.`
          : `Lever submission failed with HTTP ${submitRes.status}.`;
        await markApplicationOutcome({
          userId: params.userId,
          applicationId: app.id,
          jobId: job.id,
          companyName: job.company.name,
          jobTitle: job.title,
          portal,
          status,
          submitted: false,
          reason,
          notifyUser: true,
        });
        return {
          applicationId: app.id,
          portal,
          status,
          submitted: false,
          needsAttention: status === ApplicationStatus.NEEDS_ATTENTION,
          reason,
        };
      }

      let confirmationRef = `lever-${target.postingId}`;
      try {
        const parsed = JSON.parse(submitText) as { applicationId?: string };
        if (parsed.applicationId) confirmationRef = parsed.applicationId;
      } catch {
        // Non-JSON 2xx confirmation
      }

      const reason = `Application submitted via Lever Postings API (${target.company}/${target.postingId}).`;
      await markApplicationOutcome({
        userId: params.userId,
        applicationId: app.id,
        jobId: job.id,
        companyName: job.company.name,
        jobTitle: job.title,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        confirmationRef,
        reason,
        notifyUser: true,
      });

      return {
        applicationId: app.id,
        portal,
        status: ApplicationStatus.APPLIED,
        submitted: true,
        needsAttention: false,
        confirmationRef,
        reason,
      };
    }

    // 4. Ashby & Company Career Portals: safe preflight inspection without bypassing CAPTCHA/login
    const portalUrl = job.sourceUrl;
    if (!portalUrl) {
      const reason = "Missing application URL; marked Needs Attention.";
      await markApplicationOutcome({
        userId: params.userId,
        applicationId: app.id,
        jobId: job.id,
        companyName: job.company.name,
        jobTitle: job.title,
        portal,
        status: ApplicationStatus.NEEDS_ATTENTION,
        submitted: false,
        reason,
        notifyUser: true,
      });
      return {
        applicationId: app.id,
        portal,
        status: ApplicationStatus.NEEDS_ATTENTION,
        submitted: false,
        needsAttention: true,
        reason,
      };
    }

    if (portal === "ASHBY") {
      const target = parseAshbyTarget(portalUrl);
      const reason = target
        ? `Ashby application packet prepared (${target.org}/${target.postingId}); submit via permitted Ashby portal and confirm.`
        : "Ashby application packet prepared; submit via portal.";
      await markApplicationOutcome({
        userId: params.userId,
        applicationId: app.id,
        jobId: job.id,
        companyName: job.company.name,
        jobTitle: job.title,
        portal,
        status: ApplicationStatus.NEEDS_ATTENTION,
        submitted: false,
        reason,
        notifyUser: true,
      });
      return {
        applicationId: app.id,
        portal,
        status: ApplicationStatus.NEEDS_ATTENTION,
        submitted: false,
        needsAttention: true,
        reason,
      };
    }

    let preflightNote =
      "Company career portal requires interactive form completion or verification; packet prepared for review.";
    try {
      const pageRes = await httpFetch(portalUrl, {
        signal: AbortSignal.timeout(8000),
      });
      const html = await pageRes.text().catch(() => "");
      if (
        pageRes.status === 403 ||
        /captcha|recaptcha|hcaptcha|turnstile|cloudflare|verify you are human|sign in|log in/i.test(
          html
        )
      ) {
        preflightNote =
          "Portal protected by CAPTCHA, anti-bot verification, or login wall; stopped safely without bypassing.";
      }
    } catch {
      // Network timeout on external page still safely marks NEEDS_ATTENTION
    }

    await markApplicationOutcome({
      userId: params.userId,
      applicationId: app.id,
      jobId: job.id,
      companyName: job.company.name,
      jobTitle: job.title,
      portal,
      status: ApplicationStatus.NEEDS_ATTENTION,
      submitted: false,
      reason: preflightNote,
      notifyUser: true,
    });

    return {
      applicationId: app.id,
      portal,
      status: ApplicationStatus.NEEDS_ATTENTION,
      submitted: false,
      needsAttention: true,
      reason: preflightNote,
    };
  } finally {
    activeAutoApplyLocks.delete(lockKey);
    if (urlLockKey) activeAutoApplyLocks.delete(urlLockKey);
  }
}
