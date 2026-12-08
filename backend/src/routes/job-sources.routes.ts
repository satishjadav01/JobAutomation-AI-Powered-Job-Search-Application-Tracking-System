import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { getSchedulerStatus } from "../queues/job-discovery.queue";
import {
  fetchAllAuthorizedSources,
  resolveSourceHealth,
} from "../services/discovery/sources";

export const jobSourcesRouter = Router();

jobSourcesRouter.use(requireAuth);

jobSourcesRouter.get("/", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [settings, grouped] = await Promise.all([
      prisma.automationSetting.findUnique({
        where: { userId },
        select: { allowedSources: true },
      }),
      prisma.job.groupBy({
        by: ["source"],
        where: { userId },
        _count: { _all: true },
      }),
    ]);

    const countsMap = new Map(grouped.map((g) => [g.source, g._count._all]));
    const sources = [
      "Adzuna",
      "Greenhouse",
      "Lever",
      "Ashby",
      "USAJOBS",
      "Jooble",
      "Remotive",
      "Arbeitnow",
      "JSearch",
      "TheMuse",
    ].map((name) => ({
      name,
      enabled: settings?.allowedSources?.includes(name) ?? true,
      jobsStored: countsMap.get(name) ?? 0,
    }));

    res.json({ success: true, data: { sources } });
  } catch (err) {
    next(err);
  }
});

jobSourcesRouter.get("/status", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const forceRefresh = req.query.refresh === "true";

    const [latestSync, scheduler, persistedHealth] = await Promise.all([
      prisma.jobSyncLog.findFirst({
        where: { userId },
        orderBy: { startedAt: "desc" },
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true,
          durationMs: true,
          failedSources: true,
          sourceBreakdown: true,
        },
      }),
      getSchedulerStatus(userId),
      prisma.jobSourceHealth.findMany({
        orderBy: { sourceName: "asc" },
      }),
    ]);

    let sources = persistedHealth.map((h) => ({
      sourceId: h.sourceId,
      sourceName: h.sourceName,
      category: h.category,
      status:
        h.health === "ACTIVE" || h.health === "NO_RESULTS"
          ? ("available" as const)
          : ("unavailable" as const),
      health: h.health,
      lastAttemptedSync: h.lastAttemptedSync,
      lastSuccessfulSync: h.lastSuccessfulSync,
      fetchedCount: h.jobsFetched,
      relevantCount: h.jobsAccepted,
      rejectedCount: h.jobsRejected,
      apiErrors: h.apiErrors,
      rateLimitErrors: h.rateLimitErrors,
      httpStatus: h.lastHttpStatus,
      reason: h.lastError ?? undefined,
      nextScheduledSync: scheduler.nextRunAt,
    }));

    if (forceRefresh || sources.length === 0) {
      const liveResults = await fetchAllAuthorizedSources();
      const attemptNow = new Date();
      sources = await Promise.all(
        liveResults.map(async ({ status: s }) => {
          const health = resolveSourceHealth(s);
          const isApiError = health === "API_ERROR";
          const isRateLimit = health === "RATE_LIMITED";
          const isSuccess = health === "ACTIVE" || health === "NO_RESULTS";
          const rejectedCount =
            s.rejectedCount ?? Math.max(0, s.fetchedCount - s.relevantCount);

          const saved = await prisma.jobSourceHealth.upsert({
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
          });

          return {
            sourceId: saved.sourceId,
            sourceName: saved.sourceName,
            category: saved.category,
            status: isSuccess
              ? ("available" as const)
              : ("unavailable" as const),
            health: saved.health,
            lastAttemptedSync: saved.lastAttemptedSync,
            lastSuccessfulSync: saved.lastSuccessfulSync,
            fetchedCount: saved.jobsFetched,
            relevantCount: saved.jobsAccepted,
            rejectedCount: saved.jobsRejected,
            apiErrors: saved.apiErrors,
            rateLimitErrors: saved.rateLimitErrors,
            httpStatus: saved.lastHttpStatus,
            reason: saved.lastError ?? undefined,
            nextScheduledSync: scheduler.nextRunAt,
          };
        })
      );
    }

    res.json({
      success: true,
      data: {
        latestSync,
        nextScheduledSync: scheduler.nextRunAt,
        cron: scheduler.cron,
        sources,
      },
    });
  } catch (err) {
    next(err);
  }
});
