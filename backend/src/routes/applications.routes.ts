import { ApplicationStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { normalizeTimezone } from "../lib/timezone";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  createApplicationSchema,
  dailyReportQuerySchema,
  listApplicationsQuerySchema,
  prepareApplicationSchema,
  sendApplicationEmailSchema,
  submitApplicationSchema,
  updateApplicationSchema,
} from "../schemas/application.schema";
import {
  approveApplication,
  draftApplicationOutreachEmail,
  prepareApplication,
  sendApplicationOutreachEmail,
  submitApplication,
} from "../services/applications/submission.service";
import { executeAutoApplyForJob } from "../services/applications/portal-submitter";

export const applicationsRouter = Router();

applicationsRouter.use(requireAuth);

const ALL_STATUSES: ApplicationStatus[] = [
  "SAVED",
  "READY_TO_APPLY",
  "PENDING_APPROVAL",
  "APPLIED",
  "UNDER_REVIEW",
  "INTERVIEW",
  "REJECTED",
  "SELECTED",
  "FAILED",
];

function getDayBoundsInTimezone(
  timezone: string,
  dateStr?: string
): {
  dateLabel: string;
  start: Date;
  end: Date;
} {
  const safeTz = normalizeTimezone(timezone, env.APP_TIMEZONE || "Asia/Kolkata");
  const target =
    dateStr ??
    new Date().toLocaleDateString("en-CA", {
      timeZone: safeTz,
    });
  // Parse YYYY-MM-DD in IST (+05:30) or fall back to UTC bounds for general timezones
  const offset = safeTz === "Asia/Kolkata" ? "+05:30" : "Z";
  const start = new Date(`${target}T00:00:00.000${offset}`);
  const end = new Date(`${target}T23:59:59.999${offset}`);
  return { dateLabel: target, start, end };
}

applicationsRouter.get(
  "/",
  validate({ query: listApplicationsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { q, status, date, limit, offset } = req.validated!.query as z.infer<
        typeof listApplicationsQuerySchema
      >;

      const dayFilter = date
        ? getDayBoundsInTimezone(env.APP_TIMEZONE || "Asia/Kolkata", date)
        : null;

      const where: Prisma.ApplicationWhereInput = {
        userId,
        ...(status ? { status } : {}),
        ...(dayFilter
          ? {
              appliedAt: {
                gte: dayFilter.start,
                lte: dayFilter.end,
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                { jobTitle: { contains: q, mode: "insensitive" } },
                { companyName: { contains: q, mode: "insensitive" } },
                { jobUrl: { contains: q, mode: "insensitive" } },
                { employerResponse: { contains: q, mode: "insensitive" } },
                { job: { title: { contains: q, mode: "insensitive" } } },
                {
                  job: {
                    company: { name: { contains: q, mode: "insensitive" } },
                  },
                },
              ],
            }
          : {}),
      };

      const [items, total, grouped] = await Promise.all([
        prisma.application.findMany({
          where,
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
            logs: { orderBy: { createdAt: "desc" }, take: 5 },
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.application.count({ where }),
        prisma.application.groupBy({
          by: ["status"],
          where: { userId },
          _count: { _all: true },
        }),
      ]);

      const statusCounts: Record<string, number> = {};
      for (const s of ALL_STATUSES) statusCounts[s] = 0;
      for (const row of grouped) statusCounts[row.status] = row._count._all;

      res.json({
        success: true,
        data: {
          items,
          total,
          statusCounts,
          limit,
          offset,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.get("/stats", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const grouped = await prisma.application.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    let total = 0;
    for (const row of grouped) {
      counts[row.status] = row._count._all;
      total += row._count._all;
    }
    res.json({
      success: true,
      data: {
        total,
        submitted:
          (counts.APPLIED ?? 0) +
          (counts.SUBMITTED ?? 0) +
          (counts.CONFIRMED ?? 0),
        pending:
          (counts.READY_TO_APPLY ?? 0) +
          (counts.PENDING_APPROVAL ?? 0) +
          (counts.APPLYING ?? 0),
        needsAttention: counts.NEEDS_ATTENTION ?? 0,
        interviews: counts.INTERVIEW ?? 0,
        rejected: counts.REJECTED ?? 0,
        selected: (counts.SELECTED ?? 0) + (counts.OFFER ?? 0),
        failed: counts.FAILED ?? 0,
        byStatus: counts,
      },
    });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post(
  "/auto-apply",
  validate({
    body: z.object({
      jobId: z.string().min(1),
    }),
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { jobId } = req.validated!.body as { jobId: string };
      const match = await prisma.jobMatch.findUnique({
        where: { userId_jobId: { userId, jobId } },
      });
      const result = await executeAutoApplyForJob({
        userId,
        jobId,
        matchScore: match?.matchScore ?? 80,
        matchedSkills: match?.matchedSkills ?? [],
        missingSkills: match?.missingSkills ?? [],
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.get("/matching-jobs", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [jobs, existingApps] = await Promise.all([
      prisma.job.findMany({
        where: { userId },
        include: {
          company: true,
          jobMatches: { where: { userId }, take: 1 },
        },
        orderBy: { postedAt: "desc" },
        take: 40,
      }),
      prisma.application.findMany({
        where: { userId },
        select: { id: true, jobId: true, status: true },
      }),
    ]);

    const appByJobId = new Map<string, { id: string; status: ApplicationStatus }>();
    for (const app of existingApps) {
      if (!appByJobId.has(app.jobId)) {
        appByJobId.set(app.jobId, { id: app.id, status: app.status });
      }
    }

    const items = jobs
      .map((job) => {
        const existingApp = appByJobId.get(job.id);
        return {
          ...job,
          matchScore: job.jobMatches[0]?.matchScore ?? 80,
          matchedSkills: job.jobMatches[0]?.matchedSkills ?? job.skills,
          missingSkills: job.jobMatches[0]?.missingSkills ?? [],
          existingApplication: existingApp ?? null,
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore);

    res.json({
      success: true,
      data: items,
    });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get("/stats/summary", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [grouped, responsesCount] = await Promise.all([
      prisma.application.groupBy({
        by: ["status"],
        where: { userId },
        _count: { _all: true },
      }),
      prisma.application.count({
        where: {
          userId,
          OR: [
            {
              status: {
                in: ["UNDER_REVIEW", "INTERVIEW", "SELECTED", "REJECTED"],
              },
            },
            { employerResponse: { not: null } },
          ],
        },
      }),
    ]);

    const counts: Record<string, number> = {};
    for (const s of ALL_STATUSES) counts[s] = 0;
    for (const row of grouped) counts[row.status] = row._count._all;

    const totalApplications = Object.values(counts).reduce((a, b) => a + b, 0);

    res.json({
      success: true,
      data: {
        totalApplications,
        statusCounts: counts,
        successfulApplications: counts.SELECTED,
        pendingApplications:
          counts.SAVED + counts.READY_TO_APPLY + counts.PENDING_APPROVAL,
        appliedCount: counts.APPLIED,
        underReviewCount: counts.UNDER_REVIEW,
        interviews: counts.INTERVIEW,
        rejections: counts.REJECTED,
        failedCount: counts.FAILED,
        employerResponses: responsesCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get(
  "/report/daily",
  validate({ query: dailyReportQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { date } = req.validated!.query as z.infer<
        typeof dailyReportQuerySchema
      >;
      const settings = await prisma.automationSetting.findUnique({
        where: { userId },
        select: { timezone: true },
      });
      const { dateLabel, start, end } = getDayBoundsInTimezone(
        settings?.timezone ?? env.APP_TIMEZONE,
        date
      );

      const [applications, logs] = await Promise.all([
        prisma.application.findMany({
          where: {
            userId,
            OR: [
              { createdAt: { gte: start, lte: end } },
              { submissionConfirmedAt: { gte: start, lte: end } },
              { updatedAt: { gte: start, lte: end } },
            ],
          },
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
          },
          orderBy: { updatedAt: "desc" },
        }),
        prisma.applicationLog.findMany({
          where: {
            userId,
            createdAt: { gte: start, lte: end },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
      ]);

      const confirmedApplied = applications.filter(
        (a) =>
          a.submissionConfirmed &&
          a.submissionConfirmedAt &&
          a.submissionConfirmedAt >= start &&
          a.submissionConfirmedAt <= end
      ).length;

      const failed = applications.filter((a) => a.status === "FAILED").length;
      const pendingApproval = applications.filter(
        (a) => a.status === "PENDING_APPROVAL"
      ).length;
      const readyToApply = applications.filter(
        (a) => a.status === "READY_TO_APPLY"
      ).length;
      const interviews = applications.filter(
        (a) => a.status === "INTERVIEW"
      ).length;

      res.json({
        success: true,
        data: {
          date: dateLabel,
          summary: {
            totalTouched: applications.length,
            confirmedApplied,
            pendingApproval,
            readyToApply,
            failed,
            interviews,
            activityLogsCount: logs.length,
          },
          applications,
          logs,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.get(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const application = await prisma.application.findFirst({
        where: { id, userId },
        include: {
          job: {
            include: {
              company: true,
              jobMatches: { where: { userId }, take: 1 },
            },
          },
          resume: { omit: { fileBytes: true } },
          logs: { orderBy: { createdAt: "desc" } },
          emailMessages: { orderBy: { receivedAt: "desc" } },
        },
      });

      if (!application) {
        throw new NotFoundError("Application not found");
      }

      res.json({ success: true, data: application });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/prepare",
  validate({ body: prepareApplicationSchema }),
  async (req, res, next) => {
    try {
      const body = req.validated!.body as z.infer<
        typeof prepareApplicationSchema
      >;
      const application = await prepareApplication(req.user!.id, body);
      res.status(201).json({ success: true, data: application });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/",
  validate({ body: createApplicationSchema }),
  async (req, res, next) => {
    try {
      const body = req.validated!.body as z.infer<
        typeof createApplicationSchema
      >;

      if (body.status === "APPLIED" && !body.submissionConfirmed) {
        throw new BadRequestError(
          "Cannot mark an application as Applied unless submissionConfirmed is true."
        );
      }

      const normalizedAnswers = body.screeningAnswers?.map((qa, idx) => ({
        id: qa.id || `qa-${idx + 1}`,
        question: qa.question,
        answer: qa.answer,
      }));

      const requestedStatus =
        body.status === "SAVED" ||
        body.status === "READY_TO_APPLY" ||
        body.status === "PENDING_APPROVAL"
          ? body.status
          : "PENDING_APPROVAL";

      const prepared = await prepareApplication(req.user!.id, {
        jobId: body.jobId,
        resumeId: body.resumeId,
        requestedStatus,
        coverLetter: body.coverLetter,
        screeningAnswers: normalizedAnswers,
        employerResponse: body.employerResponse,
        notes: body.notes,
      });

      if (body.submissionConfirmed && body.status === "APPLIED") {
        const confirmed = await submitApplication(req.user!.id, prepared.id, {
          channel: "MANUAL_CONFIRMATION",
          confirmManualApproval: true,
          confirmed: true,
          confirmationNote: body.employerResponse,
        });
        res.status(201).json({ success: true, data: confirmed.application });
        return;
      }

      res.status(201).json({ success: true, data: prepared });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/:id/approve",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const updated = await approveApplication(req.user!.id, id);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/:id/submit",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: submitApplicationSchema,
  }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const body = req.validated!.body as z.infer<typeof submitApplicationSchema>;
      const result = await submitApplication(req.user!.id, id, body);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/:id/draft-email",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const updated = await draftApplicationOutreachEmail(req.user!.id, id);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/:id/send-email",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: sendApplicationEmailSchema,
  }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const body = req.validated!.body as z.infer<
        typeof sendApplicationEmailSchema
      >;
      const result = await sendApplicationOutreachEmail(req.user!.id, id, body);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.patch(
  "/:id",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: updateApplicationSchema,
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const body = req.validated!.body as z.infer<
        typeof updateApplicationSchema
      >;

      const existing = await prisma.application.findFirst({
        where: { id, userId },
        include: { job: { include: { company: true } } },
      });
      if (!existing) {
        throw new NotFoundError("Application not found");
      }

      if (body.status === "APPLIED" && !existing.submissionConfirmed) {
        throw new BadRequestError(
          "Use POST /api/applications/:id/submit to confirm submission before setting status to APPLIED."
        );
      }

      if (body.resumeId) {
        const resume = await prisma.resume.findFirst({
          where: { id: body.resumeId, userId },
          select: { id: true },
        });
        if (!resume) {
          throw new NotFoundError("Referenced resume was not found");
        }
      }

      const companyName = existing.companyName ?? existing.job.company.name;
      const jobTitle = existing.jobTitle ?? existing.job.title;

      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.application.update({
          where: { id },
          data: {
            ...(body.resumeId !== undefined ? { resumeId: body.resumeId } : {}),
            ...(body.recruiterEmail !== undefined
              ? { recruiterEmail: body.recruiterEmail }
              : {}),
            ...(body.outreachSubject !== undefined
              ? { outreachSubject: body.outreachSubject }
              : {}),
            ...(body.outreachBody !== undefined
              ? { outreachBody: body.outreachBody }
              : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            ...(body.employerResponse !== undefined
              ? { employerResponse: body.employerResponse }
              : {}),
            ...(body.coverLetter !== undefined
              ? { coverLetter: body.coverLetter }
              : {}),
            ...(body.screeningAnswers !== undefined
              ? {
                  screeningAnswers:
                    body.screeningAnswers as unknown as Prisma.InputJsonValue,
                }
              : {}),
            ...(body.notes !== undefined ? { notes: body.notes } : {}),
            ...(body.status === "READY_TO_APPLY"
              ? { approvedByUser: true, approvedAt: new Date() }
              : {}),
          },
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
            logs: { orderBy: { createdAt: "desc" } },
          },
        });

        if (body.status && body.status !== existing.status) {
          await tx.applicationLog.create({
            data: {
              userId,
              applicationId: id,
              category:
                body.status === "INTERVIEW" ||
                body.status === "SELECTED" ||
                body.status === "UNDER_REVIEW"
                  ? "RESPONSE"
                  : "APPLICATION",
              title: `${companyName} status updated to ${body.status}`,
              description:
                body.employerResponse ??
                `Application for ${jobTitle} moved from ${existing.status} to ${body.status}.`,
              status:
                body.status === "INTERVIEW" || body.status === "FAILED"
                  ? "ATTENTION"
                  : "COMPLETED",
            },
          });
        }

        return saved;
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.get(
  "/:id/status",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const app = await prisma.application.findFirst({
        where: { id, userId },
        select: {
          id: true,
          status: true,
          applicationSource: true,
          submissionChannel: true,
          submissionConfirmed: true,
          submissionConfirmedAt: true,
          confirmationRef: true,
          failureReason: true,
          employerResponse: true,
          updatedAt: true,
        },
      });
      if (!app) throw new NotFoundError("Application not found");
      res.json({ success: true, data: app });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/:id/retry",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.application.findFirst({
        where: { id, userId },
        include: { job: { include: { jobMatches: { where: { userId }, take: 1 } } } },
      });
      if (!existing) throw new NotFoundError("Application not found");
      if (existing.submissionConfirmed && existing.status === "APPLIED") {
        throw new BadRequestError("Application is already confirmed as submitted");
      }
      await prisma.application.delete({ where: { id: existing.id } });
      const match = existing.job.jobMatches[0];
      const result = await executeAutoApplyForJob({
        userId,
        jobId: existing.jobId,
        matchScore: match?.matchScore ?? existing.matchScore ?? 80,
        matchedSkills: match?.matchedSkills ?? [],
        missingSkills: match?.missingSkills ?? [],
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.delete(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const existing = await prisma.application.findFirst({
        where: { id, userId },
      });
      if (!existing) {
        throw new NotFoundError("Application not found");
      }

      await prisma.application.delete({ where: { id } });
      res.json({ success: true, data: { deletedId: id } });
    } catch (err) {
      next(err);
    }
  }
);
