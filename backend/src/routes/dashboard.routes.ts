import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import {
  getStartOfDayInTimezone,
  normalizeTimezone,
} from "../lib/timezone";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { getSchedulerStatus } from "../queues/job-discovery.queue";
import { getEmailDashboardStats } from "../services/gmail/gmail.service";

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

const rangeSchema = z.object({
  range: z.enum(["7d", "30d", "90d", "all"]).default("30d"),
});

function getRangeCutoff(range: "7d" | "30d" | "90d" | "all"): Date | null {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}

function formatMonthDay(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "2-digit" });
}

dashboardRouter.get(
  "/summary",
  validate({ query: rangeSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { range } = req.validated!.query as z.infer<typeof rangeSchema>;
      const cutoff = getRangeCutoff(range);

      const settings = await prisma.automationSetting.findUnique({
        where: { userId },
      });
      const timezone = normalizeTimezone(
        settings?.timezone,
        env.APP_TIMEZONE || "Asia/Kolkata"
      );
      const dayStart = getStartOfDayInTimezone(timezone);
      const minMatchScore = settings?.minMatchScore ?? 80;

      const [
        jobs,
        applications,
        logs,
        emailStats,
        recentEmails,
        latestDiscoveryRun,
        schedulerStatus,
        jobsFoundToday,
        newMatchingJobs,
        applicationsSubmittedToday,
        recruiterEmailsSentToday,
        failedApplicationsToday,
        failedSystemLogsToday,
      ] = await Promise.all([
        prisma.job.findMany({
          where: {
            userId,
            ...(cutoff ? { postedAt: { gte: cutoff } } : {}),
          },
          omit: { description: true },
          include: {
            company: true,
            jobMatches: {
              where: { userId },
              select: { matchScore: true, matchedSkills: true },
              take: 1,
            },
          },
          orderBy: { postedAt: "desc" },
        }),
        prisma.application.findMany({
          where: {
            userId,
            ...(cutoff ? { appliedAt: { gte: cutoff } } : {}),
          },
          omit: {
            coverLetter: true,
            outreachBody: true,
            screeningAnswers: true,
          },
          include: {
            job: {
              omit: { description: true },
              include: { company: true },
            },
            resume: { select: { id: true, title: true, fileName: true } },
          },
          orderBy: { appliedAt: "desc" },
        }),
        prisma.applicationLog.findMany({
          where: {
            userId,
            ...(cutoff ? { createdAt: { gte: cutoff } } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: 25,
        }),
        getEmailDashboardStats(userId),
        prisma.emailMessage.findMany({
          where: { userId, direction: "INBOUND" },
          include: {
            application: {
              omit: {
                coverLetter: true,
                outreachBody: true,
                screeningAnswers: true,
              },
              include: {
                job: {
                  omit: { description: true },
                  include: { company: true },
                },
              },
            },
          },
          orderBy: { receivedAt: "desc" },
          take: 5,
        }),
        prisma.discoveryRun.findFirst({
          where: { userId },
          orderBy: { createdAt: "desc" },
        }),
        getSchedulerStatus(timezone),
        prisma.job.count({
          where: { userId, createdAt: { gte: dayStart } },
        }),
        prisma.jobMatch.count({
          where: {
            userId,
            createdAt: { gte: dayStart },
            matchScore: { gte: minMatchScore },
          },
        }),
        prisma.application.count({
          where: {
            userId,
            submissionConfirmed: true,
            appliedAt: { gte: dayStart },
          },
        }),
        prisma.emailMessage.count({
          where: {
            userId,
            direction: "OUTBOUND",
            receivedAt: { gte: dayStart },
          },
        }),
        prisma.application.count({
          where: {
            userId,
            status: "FAILED",
            updatedAt: { gte: dayStart },
          },
        }),
        prisma.applicationLog.count({
          where: {
            userId,
            category: "SYSTEM",
            status: "ATTENTION",
            createdAt: { gte: dayStart },
          },
        }),
      ]);

      const totalJobsFound = jobs.length;
      const totalApplications = applications.length;
      const successfulApplications = applications.filter(
        (a) => a.status === "SELECTED"
      ).length;
      const pendingApplications = applications.filter(
        (a) =>
          a.status === "SAVED" ||
          a.status === "READY_TO_APPLY" ||
          a.status === "PENDING_APPROVAL" ||
          a.status === "APPLIED" ||
          a.status === "UNDER_REVIEW"
      ).length;
      const interviews = applications.filter(
        (a) => a.status === "INTERVIEW"
      ).length;
      const rejections = applications.filter(
        (a) => a.status === "REJECTED" || a.status === "FAILED"
      ).length;
      const employerResponses = applications.filter(
        (a) =>
          a.status === "UNDER_REVIEW" ||
          a.status === "INTERVIEW" ||
          a.status === "SELECTED" ||
          a.status === "REJECTED" ||
          Boolean(a.employerResponse)
      ).length;

      const pct = (part: number) =>
        totalApplications > 0
          ? `${((part / totalApplications) * 100).toFixed(1)}%`
          : "0.0%";

      // Build daily activity series ordered chronologically
      const dailyMap = new Map<
        string,
        { date: string; applications: number; responses: number; interviews: number }
      >();
      for (const app of [...applications].reverse()) {
        const key = formatMonthDay(app.appliedAt);
        const current = dailyMap.get(key) ?? {
          date: key,
          applications: 0,
          responses: 0,
          interviews: 0,
        };
        current.applications += 1;
        if (
          app.status === "UNDER_REVIEW" ||
          app.status === "INTERVIEW" ||
          app.status === "SELECTED" ||
          app.status === "REJECTED" ||
          Boolean(app.employerResponse)
        ) {
          current.responses += 1;
        }
        if (app.status === "INTERVIEW") {
          current.interviews += 1;
        }
        dailyMap.set(key, current);
      }

      // Build weekly search series
      const weeklyMap = new Map<
        string,
        { week: string; jobsFound: number; shortlisted: number; applied: number }
      >();
      for (const job of [...jobs].reverse()) {
        const weekStart = new Date(job.postedAt);
        weekStart.setDate(weekStart.getDate() - weekStart.getDay());
        const key = formatMonthDay(weekStart);
        const current = weeklyMap.get(key) ?? {
          week: key,
          jobsFound: 0,
          shortlisted: 0,
          applied: 0,
        };
        current.jobsFound += 1;
        if (job.status === "SHORTLISTED") current.shortlisted += 1;
        if (job.status === "APPLIED") current.applied += 1;
        weeklyMap.set(key, current);
      }

      res.json({
        success: true,
        data: {
          range,
          metrics: {
            totalJobsFound,
            jobsDelta: `${jobs.filter((j) => j.status === "SHORTLISTED").length} shortlisted`,
            totalApplications,
            applicationsDelta: `${totalApplications} tracked`,
            successfulApplications,
            successfulDelta: `${pct(successfulApplications)} offer rate`,
            pendingApplications,
            pendingDelta: `${pct(pendingApplications)} awaiting`,
            interviews,
            interviewsDelta: `${pct(interviews)} in loop`,
            rejections,
            rejectionsDelta: `${pct(rejections)} closed`,
            employerResponses,
            responsesDelta: `${pct(employerResponses)} response rate`,
          },
          dailyActivity: Array.from(dailyMap.values()),
          weeklySearch: Array.from(weeklyMap.values()),
          automation: {
            lastDiscoveryAt: latestDiscoveryRun?.createdAt ?? null,
            nextDiscoveryAt: schedulerStatus.nextRunAt,
            discoveryFrequency: schedulerStatus.frequencyLabel,
            discoveryCron: schedulerStatus.cron,
            timezone,
            autoDiscoverJobs: settings?.autoDiscoverJobs ?? false,
            autoTailorResume: settings?.autoTailorResume ?? false,
            minMatchScore,
            dailyApplicationLimit: settings?.dailyApplicationLimit ?? 10,
            jobsFoundToday,
            newMatchingJobs,
            applicationsSubmittedToday,
            recruiterEmailsSentToday,
            failedTasks:
              failedApplicationsToday +
              failedSystemLogsToday +
              schedulerStatus.failedJobsCount,
            workerStatus: schedulerStatus.workerStatus,
            schedulerAvailable: schedulerStatus.available,
            schedulerReason: schedulerStatus.reason ?? null,
            queueName: schedulerStatus.queueName,
            activeSchedulersCount: schedulerStatus.activeSchedulersCount,
          },
          jobs: jobs.slice(0, 25),
          applications: applications.slice(0, 25),
          logs,
          emailStats,
          recentEmails,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
