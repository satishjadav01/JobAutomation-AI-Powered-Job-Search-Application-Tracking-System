import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";

export const analyticsRouter = Router();

analyticsRouter.use(requireAuth);

const analyticsQuerySchema = z.object({
  range: z.enum(["today", "7d", "30d", "90d", "all"]).default("30d"),
  from: z.string().optional(),
  to: z.string().optional(),
});

function buildDateFilter(query: z.infer<typeof analyticsQuerySchema>): {
  gte?: Date;
  lte?: Date;
} {
  if (query.from || query.to) {
    return {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
  }
  if (query.range === "all") return {};
  const now = new Date();
  const cutoff = new Date(now);
  if (query.range === "today") {
    cutoff.setHours(0, 0, 0, 0);
  } else {
    const days = query.range === "7d" ? 7 : query.range === "30d" ? 30 : 90;
    cutoff.setDate(cutoff.getDate() - days);
  }
  return { gte: cutoff };
}

analyticsRouter.get(
  "/overview",
  validate({ query: analyticsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const query = req.validated!.query as z.infer<typeof analyticsQuerySchema>;
      const dateRange = buildDateFilter(query);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const [
        totalJobs,
        newJobsToday,
        matchedJobs,
        applications,
        interviewsCount,
      ] = await Promise.all([
        prisma.job.count({
          where: { userId, ...(dateRange.gte ? { postedAt: dateRange } : {}) },
        }),
        prisma.job.count({
          where: { userId, createdAt: { gte: todayStart } },
        }),
        prisma.jobMatch.count({
          where: { userId, matchScore: { gte: 75 } },
        }),
        prisma.application.findMany({
          where: { userId, ...(dateRange.gte ? { appliedAt: dateRange } : {}) },
          select: {
            status: true,
            appliedAt: true,
            createdAt: true,
            submissionConfirmed: true,
          },
        }),
        prisma.interview.count({
          where: { userId, ...(dateRange.gte ? { createdAt: dateRange } : {}) },
        }),
      ]);

      const totalApplications = applications.length;
      const applicationsSubmittedToday = applications.filter(
        (a) => a.appliedAt >= todayStart
      ).length;
      const successfulApplications = applications.filter((a) =>
        [
          "APPLIED",
          "SUBMITTED",
          "CONFIRMED",
          "UNDER_REVIEW",
          "SHORTLISTED",
          "INTERVIEW",
          "OFFER",
          "SELECTED",
        ].includes(a.status)
      ).length;
      const failedApplications = applications.filter(
        (a) => a.status === "FAILED"
      ).length;
      const pendingApplications = applications.filter((a) =>
        ["READY_TO_APPLY", "PENDING_APPROVAL", "APPLYING", "NEEDS_ATTENTION"].includes(
          a.status
        )
      ).length;
      const rejectedApplications = applications.filter(
        (a) => a.status === "REJECTED"
      ).length;
      const selectionOffers = applications.filter((a) =>
        ["OFFER", "SELECTED"].includes(a.status)
      ).length;
      const interviewsReceived = Math.max(
        interviewsCount,
        applications.filter((a) => a.status === "INTERVIEW").length
      );

      res.json({
        success: true,
        data: {
          totalJobsDiscovered: totalJobs,
          newJobsToday,
          totalMatchedJobs: matchedJobs,
          totalApplications,
          applicationsSubmittedToday,
          successfulApplications,
          failedApplications,
          pendingApplications,
          interviewsReceived,
          rejectedApplications,
          selectionOffers,
          applicationSuccessRate:
            totalApplications > 0
              ? Math.round((successfulApplications / totalApplications) * 100)
              : 0,
          interviewConversionRate:
            totalApplications > 0
              ? Math.round((interviewsReceived / totalApplications) * 100)
              : 0,
          applicationFailureRate:
            totalApplications > 0
              ? Math.round((failedApplications / totalApplications) * 100)
              : 0,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

analyticsRouter.get(
  "/jobs",
  validate({ query: analyticsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const query = req.validated!.query as z.infer<typeof analyticsQuerySchema>;
      const dateRange = buildDateFilter(query);

      const jobs = await prisma.job.findMany({
        where: { userId, ...(dateRange.gte ? { postedAt: dateRange } : {}) },
        select: { source: true, postedAt: true },
        orderBy: { postedAt: "asc" },
      });

      const bySource: Record<string, number> = {};
      const byDay: Record<string, number> = {};
      for (const j of jobs) {
        bySource[j.source] = (bySource[j.source] ?? 0) + 1;
        const day = j.postedAt.toISOString().slice(0, 10);
        byDay[day] = (byDay[day] ?? 0) + 1;
      }

      res.json({
        success: true,
        data: {
          total: jobs.length,
          bySource: Object.entries(bySource).map(([source, count]) => ({
            source,
            count,
          })),
          dailyTrend: Object.entries(byDay).map(([date, count]) => ({
            date,
            count,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

analyticsRouter.get(
  "/applications",
  validate({ query: analyticsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const query = req.validated!.query as z.infer<typeof analyticsQuerySchema>;
      const dateRange = buildDateFilter(query);

      const apps = await prisma.application.findMany({
        where: { userId, ...(dateRange.gte ? { appliedAt: dateRange } : {}) },
        select: {
          status: true,
          companyName: true,
          appliedAt: true,
          applicationSource: true,
        },
        orderBy: { appliedAt: "asc" },
      });

      const byStatus: Record<string, number> = {};
      const byCompany: Record<string, number> = {};
      const byDay: Record<string, number> = {};

      for (const app of apps) {
        byStatus[app.status] = (byStatus[app.status] ?? 0) + 1;
        const comp = app.companyName ?? "Unknown";
        byCompany[comp] = (byCompany[comp] ?? 0) + 1;
        const day = app.appliedAt.toISOString().slice(0, 10);
        byDay[day] = (byDay[day] ?? 0) + 1;
      }

      res.json({
        success: true,
        data: {
          total: apps.length,
          statusDistribution: Object.entries(byStatus).map(
            ([status, count]) => ({ status, count })
          ),
          companyBreakdown: Object.entries(byCompany)
            .map(([company, count]) => ({ company, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 15),
          dailyTrend: Object.entries(byDay).map(([date, count]) => ({
            date,
            count,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

analyticsRouter.get("/interviews", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const interviews = await prisma.interview.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    res.json({
      success: true,
      data: {
        total: interviews.length,
        items: interviews,
      },
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get("/resumes", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const resumes = await prisma.resume.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        fileName: true,
        isPrimary: true,
        _count: {
          select: { applications: true, jobMatches: true },
        },
        applications: {
          select: { status: true },
        },
      },
    });

    const items = resumes.map((r) => {
      const interviews = r.applications.filter(
        (a) => a.status === "INTERVIEW" || a.status === "SELECTED"
      ).length;
      return {
        id: r.id,
        title: r.title,
        fileName: r.fileName,
        isPrimary: r.isPrimary,
        applicationsCount: r._count.applications,
        matchedJobsCount: r._count.jobMatches,
        interviewsCount: interviews,
      };
    });

    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
});
