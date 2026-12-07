import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { AppError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { getStartOfDayInTimezone, normalizeTimezone } from "../lib/timezone";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  getSchedulerStatus,
  scheduleUserDiscovery,
} from "../queues/job-discovery.queue";
import { discoverJobsSchema, scheduleDiscoverySchema } from "../schemas/job.schema";
import { runJobDiscoveryForUser } from "../services/discovery/discovery.service";

export const jobSyncRouter = Router();

jobSyncRouter.use(requireAuth);

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

jobSyncRouter.post(
  "/start",
  validate({ body: discoverJobsSchema.optional() }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body =
        (req.validated?.body as z.infer<typeof discoverJobsSchema> | undefined) ??
        {};

      const [summary, scheduler] = await Promise.all([
        runJobDiscoveryForUser(userId, {
          triggerType: "MANUAL",
          customBoards: body.customBoards,
        }),
        getSchedulerStatus(),
      ]);

      res.json({
        success: true,
        data: {
          ...summary,
          scheduler,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobSyncRouter.get("/status", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const settings = await prisma.automationSetting.findUnique({
      where: { userId },
      select: { autoDiscoverJobs: true, timezone: true, minMatchScore: true },
    });

    const timezone = normalizeTimezone(
      settings?.timezone,
      env.APP_TIMEZONE || "Asia/Kolkata"
    );
    const dayStart = getStartOfDayInTimezone(timezone);

    const [
      scheduler,
      latestSyncLog,
      totalJobsFound,
      newJobsToday,
      matchedJobs,
      appliedJobs,
      applicationsPending,
      needsAttention,
      interviews,
      shortlistedJobs,
      rejectedApplications,
    ] = await Promise.all([
      getSchedulerStatus(timezone),
      prisma.jobSyncLog.findFirst({
        where: { userId },
        orderBy: { startedAt: "desc" },
      }),
      prisma.job.count({ where: { userId } }),
      prisma.job.count({ where: { userId, createdAt: { gte: dayStart } } }),
      prisma.jobMatch.count({
        where: { userId, matchScore: { gte: 75 } },
      }),
      prisma.application.count({
        where: {
          userId,
          status: {
            in: [
              "APPLIED",
              "UNDER_REVIEW",
              "SHORTLISTED",
              "INTERVIEW",
              "OFFER",
              "SELECTED",
            ],
          },
        },
      }),
      prisma.application.count({
        where: {
          userId,
          status: { in: ["READY_TO_APPLY", "PENDING_APPROVAL", "APPLYING"] },
        },
      }),
      prisma.application.count({
        where: { userId, status: { in: ["NEEDS_ATTENTION", "FAILED"] } },
      }),
      prisma.application.count({
        where: { userId, status: "INTERVIEW" },
      }),
      prisma.job.count({ where: { userId, status: "SHORTLISTED" } }),
      prisma.application.count({ where: { userId, status: "REJECTED" } }),
    ]);

    res.json({
      success: true,
      data: {
        autoSyncEnabled: settings?.autoDiscoverJobs ?? false,
        timezone,
        cron: scheduler.cron,
        frequencyLabel: scheduler.frequencyLabel,
        lastSyncAt: latestSyncLog?.completedAt ?? latestSyncLog?.startedAt ?? null,
        nextSyncAt: scheduler.nextRunAt,
        scheduler,
        latestSyncLog,
        stats: {
          totalJobsFound,
          newJobsToday,
          matchedJobs,
          appliedJobs,
          applicationsPending,
          needsAttention,
          interviews,
          shortlistedJobs,
          rejectedApplications,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

jobSyncRouter.get(
  "/history",
  validate({ query: historyQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { limit, offset } = req.validated!.query as z.infer<
        typeof historyQuerySchema
      >;

      const [items, total] = await Promise.all([
        prisma.jobSyncLog.findMany({
          where: { userId },
          orderBy: { startedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.jobSyncLog.count({ where: { userId } }),
      ]);

      res.json({
        success: true,
        data: {
          items,
          total,
          limit,
          offset,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobSyncRouter.post(
  "/toggle",
  validate({ body: scheduleDiscoverySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { enabled, cron, timezone } = req.validated!.body as z.infer<
        typeof scheduleDiscoverySchema
      >;

      const scheduler = await scheduleUserDiscovery(
        userId,
        enabled,
        cron,
        timezone
      );
      if (!scheduler.available) {
        throw new AppError(
          scheduler.reason ?? "BullMQ scheduler requires an active Redis connection",
          503,
          "SCHEDULER_UNAVAILABLE",
          { scheduler }
        );
      }

      res.json({
        success: true,
        data: {
          autoSyncEnabled: enabled,
          scheduler,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobSyncRouter.post(
  "/run",
  validate({ body: discoverJobsSchema.optional() }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body =
        (req.validated?.body as z.infer<typeof discoverJobsSchema> | undefined) ??
        {};
      const [summary, scheduler] = await Promise.all([
        runJobDiscoveryForUser(userId, {
          triggerType: "MANUAL",
          customBoards: body.customBoards,
        }),
        getSchedulerStatus(),
      ]);
      res.json({ success: true, data: { ...summary, scheduler } });
    } catch (err) {
      next(err);
    }
  }
);

jobSyncRouter.post("/stop", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    await prisma.automationSetting.upsert({
      where: { userId },
      update: { autoDiscoverJobs: false },
      create: { userId, autoDiscoverJobs: false },
    });
    const scheduler = await scheduleUserDiscovery(userId, false).catch(() =>
      getSchedulerStatus()
    );
    res.json({
      success: true,
      data: {
        autoSyncEnabled: false,
        scheduler,
      },
    });
  } catch (err) {
    next(err);
  }
});
