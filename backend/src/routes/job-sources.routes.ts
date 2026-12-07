import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { fetchAllAuthorizedSources } from "../services/discovery/sources";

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
    const [latestSync, liveResults] = await Promise.all([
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
      fetchAllAuthorizedSources().then((results) => results.map((r) => r.status)),
    ]);

    res.json({
      success: true,
      data: {
        latestSync,
        sources: liveResults,
      },
    });
  } catch (err) {
    next(err);
  }
});

