import { ApplicationStatus, Prisma } from "@prisma/client";
import { AppError, BadRequestError, NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import {
  generateCoverLetterAndAnswers,
  generateRecruiterOutreachEmail,
  type CommonQuestionAnswer,
} from "../ai/ai-provider";
import { loadUserResumeAttachment } from "../ai/resume-attachment";
import { sendAuthorizedRecruiterEmail } from "../gmail/gmail.service";

export type SubmissionChannel =
  | "AUTHORIZED_API"
  | "PERMITTED_BROWSER"
  | "MANUAL_CONFIRMATION";

export interface DuplicateMatch {
  id: string;
  status: ApplicationStatus;
  companyName: string | null;
  jobTitle: string | null;
}

export async function findDuplicateApplication(
  userId: string,
  params: {
    jobId: string;
    jobUrl?: string | null;
    companyName?: string | null;
    jobTitle?: string | null;
    excludeApplicationId?: string;
  }
): Promise<DuplicateMatch | null> {
  const existing = await prisma.application.findMany({
    where: {
      userId,
      status: { not: ApplicationStatus.FAILED },
      ...(params.excludeApplicationId
        ? { id: { not: params.excludeApplicationId } }
        : {}),
    },
    select: {
      id: true,
      jobId: true,
      status: true,
      jobUrl: true,
      companyName: true,
      jobTitle: true,
      job: {
        select: {
          title: true,
          sourceUrl: true,
          company: { select: { name: true } },
        },
      },
    },
  });

  const normalizeUrl = (u?: string | null) =>
    u ? u.trim().toLowerCase().replace(/\/+$/, "") : null;

  const targetUrl = normalizeUrl(params.jobUrl);
  const targetSig =
    params.companyName && params.jobTitle
      ? `${params.companyName.trim().toLowerCase()}::${params.jobTitle.trim().toLowerCase()}`
      : null;

  for (const row of existing) {
    if (row.jobId === params.jobId) {
      return {
        id: row.id,
        status: row.status,
        companyName: row.companyName ?? row.job.company.name,
        jobTitle: row.jobTitle ?? row.job.title,
      };
    }

    const rowUrl = normalizeUrl(row.jobUrl ?? row.job.sourceUrl);
    if (targetUrl && rowUrl && targetUrl === rowUrl) {
      return {
        id: row.id,
        status: row.status,
        companyName: row.companyName ?? row.job.company.name,
        jobTitle: row.jobTitle ?? row.job.title,
      };
    }

    const rowCompany = row.companyName ?? row.job.company.name;
    const rowTitle = row.jobTitle ?? row.job.title;
    const rowSig = `${rowCompany.trim().toLowerCase()}::${rowTitle.trim().toLowerCase()}`;
    if (targetSig && targetSig === rowSig) {
      return {
        id: row.id,
        status: row.status,
        companyName: rowCompany,
        jobTitle: rowTitle,
      };
    }
  }

  return null;
}

export async function prepareApplication(
  userId: string,
  params: {
    jobId: string;
    resumeId?: string;
    requestedStatus?: "SAVED" | "READY_TO_APPLY" | "PENDING_APPROVAL";
    coverLetter?: string;
    screeningAnswers?: CommonQuestionAnswer[];
    employerResponse?: string;
    notes?: string;
  }
) {
  const [user, job, settings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    }),
    prisma.job.findFirst({
      where: { id: params.jobId, userId },
      include: {
        company: true,
        jobMatches: { where: { userId }, take: 1 },
      },
    }),
    prisma.automationSetting.findUnique({ where: { userId } }),
  ]);

  if (!job) {
    throw new NotFoundError("Referenced job was not found");
  }

  const duplicate = await findDuplicateApplication(userId, {
    jobId: job.id,
    jobUrl: job.sourceUrl,
    companyName: job.company.name,
    jobTitle: job.title,
  });

  if (duplicate) {
    throw new AppError(
      `Duplicate application detected for ${duplicate.jobTitle ?? job.title} at ${duplicate.companyName ?? job.company.name} (current status: ${duplicate.status})`,
      409,
      "DUPLICATE_APPLICATION",
      {
        existingApplicationId: duplicate.id,
        existingStatus: duplicate.status,
      }
    );
  }

  let resume = null;
  if (params.resumeId) {
    resume = await prisma.resume.findFirst({
      where: { id: params.resumeId, userId },
    });
    if (!resume) {
      throw new NotFoundError("Referenced resume was not found");
    }
  } else {
    resume = await prisma.resume.findFirst({
      where: { userId, isPrimary: true },
    });
  }

  const existingMatch = job.jobMatches[0];
  let coverLetter =
    params.coverLetter ?? existingMatch?.coverLetter ?? undefined;
  let screeningAnswers =
    params.screeningAnswers ??
    (Array.isArray(existingMatch?.commonAnswers)
      ? (existingMatch.commonAnswers as unknown as CommonQuestionAnswer[])
      : undefined);

  if (!coverLetter || !screeningAnswers || screeningAnswers.length === 0) {
    const generated = await generateCoverLetterAndAnswers({
      candidateName: user?.fullName ?? "Candidate",
      resumeText: resume?.extractedText ?? resume?.summary ?? "",
      resumeSkills: resume?.extractedSkills ?? job.skills,
      experienceLabel: resume?.experienceLabel ?? "1.5+ years",
      jobTitle: job.title,
      companyName: job.company.name,
      jobLocation: job.location,
      jobDescription: job.description ?? "",
      matchedSkills: existingMatch?.matchedSkills ?? job.skills,
      missingSkills: existingMatch?.missingSkills ?? [],
    });

    coverLetter = coverLetter ?? generated.coverLetter;
    screeningAnswers =
      screeningAnswers && screeningAnswers.length > 0
        ? screeningAnswers
        : generated.commonAnswers;
  }

  const outreachDraft = await generateRecruiterOutreachEmail({
    candidateName: user?.fullName ?? "Candidate",
    resumeSkills: resume?.extractedSkills ?? job.skills,
    experienceLabel: resume?.experienceLabel ?? "1.5+ years",
    jobTitle: job.title,
    companyName: job.company.name,
    jobLocation: job.location,
    matchedSkills: existingMatch?.matchedSkills ?? job.skills,
    hasAttachment: Boolean(resume),
  });

  const requireApproval = settings?.requireApprovalBeforeApply ?? true;
  const initialStatus: ApplicationStatus =
    params.requestedStatus ??
    (requireApproval
      ? ApplicationStatus.PENDING_APPROVAL
      : ApplicationStatus.READY_TO_APPLY);

  const approvedByUser = initialStatus === ApplicationStatus.READY_TO_APPLY;

  const created = await prisma.$transaction(async (tx) => {
    const app = await tx.application.create({
      data: {
        userId,
        jobId: job.id,
        resumeId: resume?.id,
        companyName: job.company.name,
        jobTitle: job.title,
        jobUrl: job.sourceUrl,
        recruiterEmail: job.recruiterEmail,
        outreachSubject: outreachDraft.subject,
        outreachBody: outreachDraft.body,
        status: initialStatus,
        employerResponse:
          params.employerResponse ??
          (initialStatus === ApplicationStatus.PENDING_APPROVAL
            ? "Awaiting manual approval before submission"
            : "Prepared for submission"),
        coverLetter,
        screeningAnswers: screeningAnswers as unknown as Prisma.InputJsonValue,
        notes: params.notes,
        approvedByUser,
        approvedAt: approvedByUser ? new Date() : null,
        submissionConfirmed: false,
      },
      include: {
        job: { include: { company: true } },
        resume: { select: { id: true, title: true, fileName: true } },
        logs: { orderBy: { createdAt: "desc" } },
      },
    });

    await tx.applicationLog.create({
      data: {
        userId,
        applicationId: app.id,
        category: "APPLICATION",
        title: `Prepared application for ${job.title} at ${job.company.name}`,
        description: `Status set to ${initialStatus} with customized cover letter and ${screeningAnswers?.length ?? 0} prepared form answers.`,
        status:
          initialStatus === ApplicationStatus.PENDING_APPROVAL
            ? "ATTENTION"
            : "COMPLETED",
      },
    });

    return app;
  });

  return created;
}

export async function approveApplication(userId: string, applicationId: string) {
  const existing = await prisma.application.findFirst({
    where: { id: applicationId, userId },
    include: { job: { include: { company: true } } },
  });

  if (!existing) {
    throw new NotFoundError("Application not found");
  }

  if (existing.submissionConfirmed) {
    throw new BadRequestError("Application has already been submitted and confirmed");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.application.update({
      where: { id: applicationId },
      data: {
        approvedByUser: true,
        approvedAt: new Date(),
        status: ApplicationStatus.READY_TO_APPLY,
        failureReason: null,
        employerResponse: "Manually approved — ready for submission",
      },
      include: {
        job: { include: { company: true } },
        resume: { select: { id: true, title: true, fileName: true } },
        logs: { orderBy: { createdAt: "desc" } },
      },
    });

    await tx.applicationLog.create({
      data: {
        userId,
        applicationId,
        category: "APPLICATION",
        title: `Manual approval granted for ${existing.companyName ?? existing.job.company.name}`,
        description: `Application moved to READY_TO_APPLY for ${existing.jobTitle ?? existing.job.title}.`,
        status: "COMPLETED",
      },
    });

    return updated;
  });
}

export async function submitApplication(
  userId: string,
  applicationId: string,
  params: {
    channel: SubmissionChannel;
    confirmManualApproval?: boolean;
    confirmed?: boolean;
    submissionEndpoint?: string;
    detectedRestriction?: "CAPTCHA" | "MFA" | "PLATFORM_RESTRICTION";
    confirmationNote?: string;
  }
) {
  const [existing, settings] = await Promise.all([
    prisma.application.findFirst({
      where: { id: applicationId, userId },
      include: {
        job: { include: { company: true } },
        resume: { select: { id: true, title: true, fileName: true } },
      },
    }),
    prisma.automationSetting.findUnique({ where: { userId } }),
  ]);

  if (!existing) {
    throw new NotFoundError("Application not found");
  }

  if (existing.submissionConfirmed && existing.status === ApplicationStatus.APPLIED) {
    throw new BadRequestError("Application submission is already confirmed");
  }

  const companyName = existing.companyName ?? existing.job.company.name;
  const jobTitle = existing.jobTitle ?? existing.job.title;
  const requireApproval = settings?.requireApprovalBeforeApply ?? true;
  const isApproved =
    existing.approvedByUser || Boolean(params.confirmManualApproval);

  // Enforce manual approval gate before submission
  if (requireApproval && !isApproved) {
    const pendingApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.PENDING_APPROVAL,
          submissionConfirmed: false,
          employerResponse: "Manual approval required before submission",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Submission paused for manual approval (${companyName})`,
          description: `Submission blocked because manual approval is required before submitting ${jobTitle}.`,
          status: "ATTENTION",
        },
      });

      return saved;
    });

    return {
      submitted: false,
      requiresApproval: true,
      application: pendingApp,
      message: "Manual approval required before final submission.",
    };
  }

  // Never bypass CAPTCHA, MFA, or platform restrictions
  if (params.detectedRestriction) {
    const reason = `Stopped safely: ${params.detectedRestriction} detected. JobPilot AI never bypasses CAPTCHA, MFA, or platform restrictions.`;
    const blockedApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.FAILED,
          submissionChannel: params.channel,
          submissionConfirmed: false,
          failureReason: reason,
          employerResponse: `Blocked (${params.detectedRestriction})`,
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Submission halted at ${companyName} (${params.detectedRestriction})`,
          description: reason,
          status: "ATTENTION",
        },
      });

      return saved;
    });

    return {
      submitted: false,
      blockedByRestriction: true,
      application: blockedApp,
      message: reason,
    };
  }

  // Channel: MANUAL_CONFIRMATION — user confirms they submitted in permitted browser
  if (params.channel === "MANUAL_CONFIRMATION") {
    if (!params.confirmed) {
      throw new BadRequestError(
        "Submission confirmation flag (confirmed: true) is required to mark an application as Applied."
      );
    }

    const now = new Date();
    const confirmedApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.APPLIED,
          approvedByUser: true,
          approvedAt: existing.approvedAt ?? now,
          submissionChannel: "MANUAL_CONFIRMATION",
          submissionConfirmed: true,
          submissionConfirmedAt: now,
          appliedAt: now,
          failureReason: null,
          employerResponse:
            params.confirmationNote ?? "Submission confirmed by user",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.job.update({
        where: { id: existing.jobId },
        data: { status: "APPLIED" },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Application confirmed as Applied (${companyName})`,
          description:
            params.confirmationNote ??
            `User confirmed submission of ${jobTitle} via permitted browser workflow.`,
          status: "COMPLETED",
        },
      });

      await tx.notification.create({
        data: {
          userId,
          title: `Applied to ${companyName}`,
          description: `${jobTitle} submission confirmed and recorded.`,
          href: `/applications/${applicationId}`,
        },
      });

      return saved;
    });

    return {
      submitted: true,
      application: confirmedApp,
      message: "Application submission confirmed and marked as Applied.",
    };
  }

  // Channel: PERMITTED_BROWSER — prepare packet & launch URL, never falsely mark Applied
  if (params.channel === "PERMITTED_BROWSER") {
    const launchUrl = existing.jobUrl ?? existing.job.sourceUrl;
    if (!launchUrl) {
      const failedApp = await prisma.$transaction(async (tx) => {
        const saved = await tx.application.update({
          where: { id: applicationId },
          data: {
            status: ApplicationStatus.FAILED,
            submissionChannel: "PERMITTED_BROWSER",
            submissionConfirmed: false,
            failureReason: "Job URL is missing for permitted browser submission.",
            employerResponse: "Submission failed: missing Job URL",
          },
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
            logs: { orderBy: { createdAt: "desc" } },
          },
        });

        await tx.applicationLog.create({
          data: {
            userId,
            applicationId,
            category: "APPLICATION",
            title: `Browser workflow failed for ${companyName}`,
            description: "Job URL is missing; cannot open career application page.",
            status: "ATTENTION",
          },
        });

        return saved;
      });

      return {
        submitted: false,
        application: failedApp,
        message: "Job URL is missing; application marked as Failed.",
      };
    }

    const readyApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          approvedByUser: true,
          approvedAt: existing.approvedAt ?? new Date(),
          status: ApplicationStatus.READY_TO_APPLY,
          submissionChannel: "PERMITTED_BROWSER",
          submissionConfirmed: false,
          failureReason: null,
          employerResponse: "Opened permitted browser workflow — awaiting submission confirmation",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Permitted browser packet prepared for ${companyName}`,
          description: `Prepared cover letter and answers for ${launchUrl}. Awaiting user submission confirmation.`,
          status: "ACTIVE",
        },
      });

      return saved;
    });

    return {
      submitted: false,
      awaitingConfirmation: true,
      launchUrl,
      application: readyApp,
      message:
        "Permitted browser packet prepared. Complete any required verification in your browser and confirm submission.",
    };
  }

  // Channel: AUTHORIZED_API — submit only to an authorized API endpoint and verify 2xx confirmation
  if (!params.submissionEndpoint) {
    const reason =
      "No authorized submission API endpoint is configured for this job portal. Use the permitted browser workflow and confirm submission manually.";
    const failedApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.FAILED,
          submissionChannel: "AUTHORIZED_API",
          submissionConfirmed: false,
          failureReason: reason,
          employerResponse: "Authorized API endpoint unavailable",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Authorized API submission failed (${companyName})`,
          description: reason,
          status: "ATTENTION",
        },
      });

      return saved;
    });

    return {
      submitted: false,
      application: failedApp,
      message: reason,
    };
  }

  // Execute authorized HTTP submission with timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(params.submissionEndpoint, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId: existing.jobId,
        jobTitle,
        companyName,
        coverLetter: existing.coverLetter,
        screeningAnswers: existing.screeningAnswers,
        resumeFileName: existing.resume?.fileName,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      const requiresChallenge = /captcha|mfa|challenge|forbidden/i.test(
        errText
      );
      const reason = requiresChallenge
        ? `Authorized API returned HTTP ${response.status} indicating CAPTCHA/MFA/restriction; stopped without bypassing.`
        : `Authorized API submission failed with HTTP ${response.status}.`;

      const failedApp = await prisma.$transaction(async (tx) => {
        const saved = await tx.application.update({
          where: { id: applicationId },
          data: {
            status: ApplicationStatus.FAILED,
            submissionChannel: "AUTHORIZED_API",
            submissionConfirmed: false,
            failureReason: reason,
            employerResponse: `Submission failed (HTTP ${response.status})`,
          },
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
            logs: { orderBy: { createdAt: "desc" } },
          },
        });

        await tx.applicationLog.create({
          data: {
            userId,
            applicationId,
            category: "APPLICATION",
            title: `Submission failed at ${companyName}`,
            description: reason,
            status: "ATTENTION",
          },
        });

        return saved;
      });

      return {
        submitted: false,
        application: failedApp,
        message: reason,
      };
    }

    const now = new Date();
    const appliedApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.APPLIED,
          approvedByUser: true,
          approvedAt: existing.approvedAt ?? now,
          submissionChannel: "AUTHORIZED_API",
          submissionConfirmed: true,
          submissionConfirmedAt: now,
          appliedAt: now,
          failureReason: null,
          employerResponse: "Confirmed by authorized submission API",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.job.update({
        where: { id: existing.jobId },
        data: { status: "APPLIED" },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Submitted via authorized API to ${companyName}`,
          description: `Confirmed HTTP ${response.status} submission for ${jobTitle}.`,
          status: "COMPLETED",
        },
      });

      await tx.notification.create({
        data: {
          userId,
          title: `Applied to ${companyName}`,
          description: `${jobTitle} confirmed via authorized API.`,
          href: `/applications/${applicationId}`,
        },
      });

      return saved;
    });

    return {
      submitted: true,
      application: appliedApp,
      message: "Application confirmed via authorized API and marked as Applied.",
    };
  } catch (err) {
    const reason =
      err instanceof Error
        ? `Authorized API request failed: ${err.message}`
        : "Authorized API request failed";

    const failedApp = await prisma.$transaction(async (tx) => {
      const saved = await tx.application.update({
        where: { id: applicationId },
        data: {
          status: ApplicationStatus.FAILED,
          submissionChannel: "AUTHORIZED_API",
          submissionConfirmed: false,
          failureReason: reason,
          employerResponse: "Submission network error",
        },
        include: {
          job: { include: { company: true } },
          resume: { select: { id: true, title: true, fileName: true } },
          logs: { orderBy: { createdAt: "desc" } },
        },
      });

      await tx.applicationLog.create({
        data: {
          userId,
          applicationId,
          category: "APPLICATION",
          title: `Submission network error (${companyName})`,
          description: reason,
          status: "ATTENTION",
        },
      });

      return saved;
    });

    return {
      submitted: false,
      application: failedApp,
      message: reason,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function draftApplicationOutreachEmail(
  userId: string,
  applicationId: string
) {
  const existing = await prisma.application.findFirst({
    where: { id: applicationId, userId },
    include: {
      job: {
        include: {
          company: true,
          jobMatches: { where: { userId }, take: 1 },
        },
      },
      resume: {
        select: {
          id: true,
          fileName: true,
          extractedSkills: true,
          experienceLabel: true,
        },
      },
    },
  });

  if (!existing) {
    throw new NotFoundError("Application not found");
  }

  const [user, primaryResume] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    }),
    existing.resume
      ? Promise.resolve(existing.resume)
      : prisma.resume.findFirst({
          where: { userId, isPrimary: true },
          select: {
            id: true,
            fileName: true,
            extractedSkills: true,
            experienceLabel: true,
          },
        }),
  ]);

  const match = existing.job.jobMatches[0];
  const draft = await generateRecruiterOutreachEmail({
    candidateName: user?.fullName ?? "Candidate",
    resumeSkills: primaryResume?.extractedSkills ?? existing.job.skills,
    experienceLabel: primaryResume?.experienceLabel ?? "1.5+ years",
    jobTitle: existing.jobTitle ?? existing.job.title,
    companyName: existing.companyName ?? existing.job.company.name,
    jobLocation: existing.job.location,
    matchedSkills: match?.matchedSkills ?? existing.job.skills,
    hasAttachment: Boolean(primaryResume),
  });

  const updated = await prisma.application.update({
    where: { id: applicationId },
    data: {
      recruiterEmail: existing.recruiterEmail ?? existing.job.recruiterEmail,
      outreachSubject: draft.subject,
      outreachBody: draft.body,
      ...(existing.resumeId ? {} : primaryResume ? { resumeId: primaryResume.id } : {}),
    },
    include: {
      job: { include: { company: true } },
      resume: { select: { id: true, title: true, fileName: true } },
      logs: { orderBy: { createdAt: "desc" } },
    },
  });

  return updated;
}

export async function sendApplicationOutreachEmail(
  userId: string,
  applicationId: string,
  params: {
    recruiterEmail: string;
    subject: string;
    body: string;
    resumeId?: string;
  }
) {
  const existing = await prisma.application.findFirst({
    where: { id: applicationId, userId },
    include: {
      job: { include: { company: true } },
      resume: { select: { id: true, title: true, fileName: true } },
    },
  });

  if (!existing) {
    throw new NotFoundError("Application not found");
  }

  const companyName = existing.companyName ?? existing.job.company.name;
  const jobTitle = existing.jobTitle ?? existing.job.title;
  const loadedResume = await loadUserResumeAttachment(
    userId,
    params.resumeId ?? existing.resumeId
  );

  await sendAuthorizedRecruiterEmail({
    userId,
    applicationId,
    to: params.recruiterEmail,
    subject: params.subject,
    bodyText: params.body,
    attachment: loadedResume?.attachment,
  });

  const now = new Date();
  const nextStatus =
    existing.status === ApplicationStatus.INTERVIEW ||
    existing.status === ApplicationStatus.SELECTED ||
    existing.status === ApplicationStatus.UNDER_REVIEW
      ? existing.status
      : ApplicationStatus.APPLIED;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.application.update({
      where: { id: applicationId },
      data: {
        recruiterEmail: params.recruiterEmail.trim().toLowerCase(),
        outreachSubject: params.subject.trim(),
        outreachBody: params.body.trim(),
        resumeId: loadedResume?.resume.id ?? existing.resumeId,
        approvedByUser: true,
        approvedAt: existing.approvedAt ?? now,
        status: nextStatus,
        submissionChannel: "AUTHORIZED_API",
        submissionConfirmed: true,
        submissionConfirmedAt: existing.submissionConfirmedAt ?? now,
        appliedAt: now,
        failureReason: null,
        employerResponse: `Recruiter email sent to ${params.recruiterEmail.trim().toLowerCase()}${loadedResume?.attachment ? ` (${loadedResume.attachment.filename} attached)` : ""}`,
      },
      include: {
        job: { include: { company: true } },
        resume: { select: { id: true, title: true, fileName: true } },
        logs: { orderBy: { createdAt: "desc" } },
      },
    });

    await tx.job.update({
      where: { id: existing.jobId },
      data: {
        status: "APPLIED",
        recruiterEmail:
          existing.job.recruiterEmail ??
          params.recruiterEmail.trim().toLowerCase(),
      },
    });

    await tx.applicationLog.create({
      data: {
        userId,
        applicationId,
        category: "APPLICATION",
        title: `Recruiter email sent & applied to ${companyName}`,
        description: `Sent "${params.subject.trim()}" to ${params.recruiterEmail.trim().toLowerCase()}${loadedResume?.attachment ? ` with ${loadedResume.attachment.filename} attached` : ""}.`,
        status: "COMPLETED",
      },
    });

    await tx.notification.create({
      data: {
        userId,
        title: `Applied to ${companyName} via Email`,
        description: `Sent recruiter outreach for ${jobTitle}${loadedResume?.attachment ? ` with ${loadedResume.attachment.filename}` : ""}.`,
        href: `/applications/${applicationId}`,
      },
    });

    return saved;
  });

  return {
    sent: true,
    attachedResume: loadedResume?.attachment?.filename ?? null,
    application: updated,
  };
}
