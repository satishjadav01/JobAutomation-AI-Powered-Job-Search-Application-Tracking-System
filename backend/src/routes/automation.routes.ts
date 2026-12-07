import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  getSchedulerStatus,
  scheduleUserDiscovery,
} from "../queues/job-discovery.queue";
import { updateAutomationSettingsSchema } from "../schemas/profile.schema";
import { runJobDiscoveryForUser } from "../services/discovery/discovery.service";

export const automationRouter = Router();

automationRouter.use(requireAuth);

automationRouter.get("/status", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [settings, scheduler, latestSyncLog] = await Promise.all([
      prisma.automationSetting.findUnique({ where: { userId } }),
      getSchedulerStatus(),
      prisma.jobSyncLog.findFirst({
        where: { userId },
        orderBy: { startedAt: "desc" },
      }),
    ]);

    res.json({
      success: true,
      data: {
        active: Boolean(settings?.autoDiscoverJobs),
        autoApplyEnabled: Boolean(settings?.autoApplyEnabled),
        settings,
        scheduler,
        latestSyncLog,
      },
    });
  } catch (err) {
    next(err);
  }
});

automationRouter.get("/settings", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    let settings = await prisma.automationSetting.findUnique({
      where: { userId },
    });

    if (!settings) {
      settings = await prisma.automationSetting.create({
        data: { userId },
      });
    }

    const scheduler = await getSchedulerStatus();
    res.json({
      success: true,
      data: {
        settings,
        scheduler,
      },
    });
  } catch (err) {
    next(err);
  }
});

automationRouter.put(
  "/settings",
  validate({ body: updateAutomationSettingsSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<
        typeof updateAutomationSettingsSchema
      >;

      // Keep requireApprovalBeforeApply synced inversely when autoApplyEnabled is explicitly toggled
      const normalizedData = {
        ...body,
        ...(body.autoApplyEnabled !== undefined &&
        body.requireApprovalBeforeApply === undefined
          ? { requireApprovalBeforeApply: !body.autoApplyEnabled }
          : {}),
      };

      const settings = await prisma.automationSetting.upsert({
        where: { userId },
        update: normalizedData,
        create: {
          userId,
          ...normalizedData,
        },
      });

      if (body.autoDiscoverJobs !== undefined || body.timezone !== undefined) {
        await scheduleUserDiscovery(
          userId,
          settings.autoDiscoverJobs
        ).catch(() => undefined);
      }

      const scheduler = await getSchedulerStatus();
      res.json({
        success: true,
        data: {
          settings,
          scheduler,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

const startAutomationBodySchema = z.object({
  autoApplyEnabled: z.boolean().optional(),
  runImmediateSync: z.boolean().default(false),
});

automationRouter.post(
  "/start",
  validate({ body: startAutomationBodySchema.optional() }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = (req.validated?.body ?? {}) as z.infer<
        typeof startAutomationBodySchema
      >;
      const autoApply = body.autoApplyEnabled ?? true;

      const settings = await prisma.automationSetting.upsert({
        where: { userId },
        update: {
          autoDiscoverJobs: true,
          autoApplyEnabled: autoApply,
          requireApprovalBeforeApply: !autoApply,
        },
        create: {
          userId,
          autoDiscoverJobs: true,
          autoApplyEnabled: autoApply,
          requireApprovalBeforeApply: !autoApply,
        },
      });

      const scheduler = await scheduleUserDiscovery(userId, true).catch(() =>
        getSchedulerStatus()
      );

      let syncSummary = null;
      if (body.runImmediateSync) {
        syncSummary = await runJobDiscoveryForUser(userId, {
          triggerType: "MANUAL",
          autoQueue: true,
        });
      }

      res.json({
        success: true,
        data: {
          settings,
          scheduler,
          syncSummary,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

automationRouter.post("/stop", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const settings = await prisma.automationSetting.upsert({
      where: { userId },
      update: {
        autoDiscoverJobs: false,
        autoApplyEnabled: false,
      },
      create: {
        userId,
        autoDiscoverJobs: false,
        autoApplyEnabled: false,
      },
    });

    const scheduler = await scheduleUserDiscovery(userId, false).catch(() =>
      getSchedulerStatus()
    );

    res.json({
      success: true,
      data: {
        settings,
        scheduler,
      },
    });
  } catch (err) {
    next(err);
  }
});
