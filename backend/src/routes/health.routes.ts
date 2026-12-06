import { Router } from "express";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { getSchedulerStatus } from "../queues/job-discovery.queue";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const scheduler = await getSchedulerStatus().catch(() => null);

    res.json({
      success: true,
      data: {
        status: "ok",
        database: "connected",
        redis: scheduler?.available ? "connected" : "unavailable",
        workerStatus: scheduler?.workerStatus ?? "unavailable",
        discoveryCron: scheduler?.cron ?? env.DISCOVERY_CRON,
        gmailSyncCron: scheduler?.gmailSyncCron ?? env.GMAIL_SYNC_CRON,
        timezone: scheduler?.timezone ?? env.APP_TIMEZONE,
        activeDiscoverySchedulers: scheduler?.activeSchedulersCount ?? 0,
        activeGmailSchedulers: scheduler?.activeGmailSchedulersCount ?? 0,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      error: {
        code: "HEALTH_CHECK_FAILED",
        message:
          err instanceof Error ? err.message : "Database health check failed",
      },
    });
  }
});
