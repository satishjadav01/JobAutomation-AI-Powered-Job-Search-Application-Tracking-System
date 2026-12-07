import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import {
  getSchedulerStatus,
  scheduleUserDiscovery,
} from "../../queues/job-discovery.queue";
import {
  deleteAgentMemory,
  listAgentMemory,
  upsertAgentMemory,
} from "./agent-memory";
import { AGENT_TOOL_REGISTRY } from "./agent-tools";
import {
  cancelAgentTask,
  retryAgentTask,
  runAgentChat,
} from "./agent.service";

export const agentChatSchema = z.object({
  message: z.string().trim().min(1, "Message is required").max(4000),
  conversationId: z.string().trim().min(1).optional(),
  confirmExternal: z.boolean().optional(),
});

export const agentMemoryUpsertSchema = z.object({
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(2000),
  category: z.enum(["PREFERENCE", "SUMMARY", "TASK"]).default("PREFERENCE"),
});

export const agentSettingsSchema = z.object({
  agentAutoExecuteExternal: z.boolean().optional(),
  agentMaxSteps: z.coerce.number().int().min(1).max(8).optional(),
  autoDiscoverJobs: z.boolean().optional(),
  autoApplyEnabled: z.boolean().optional(),
  requireApprovalBeforeApply: z.boolean().optional(),
  minMatchScore: z.coerce.number().int().min(30).max(100).optional(),
});

export async function handleAgentChat(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body = req.validated!.body as z.infer<typeof agentChatSchema>;
    const report = await runAgentChat({
      userId: req.user!.id,
      message: body.message,
      conversationId: body.conversationId,
      confirmExternal: body.confirmExternal,
    });
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
}

export async function listConversations(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const items = await prisma.agentConversation.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
      take: 30,
      include: { _count: { select: { messages: true, tasks: true } } },
    });
    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function getConversation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = req.validated!.params as { id: string };
    const conv = await prisma.agentConversation.findFirst({
      where: { id, userId: req.user!.id },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
        tasks: {
          orderBy: { createdAt: "desc" },
          include: { toolExecutions: { orderBy: { createdAt: "asc" } } },
        },
      },
    });
    if (!conv) throw new NotFoundError("Conversation not found");
    res.json({ success: true, data: conv });
  } catch (err) {
    next(err);
  }
}

export async function deleteConversation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = req.validated!.params as { id: string };
    const existing = await prisma.agentConversation.findFirst({
      where: { id, userId: req.user!.id },
    });
    if (!existing) throw new NotFoundError("Conversation not found");
    await prisma.agentConversation.delete({ where: { id } });
    res.json({ success: true, data: { deletedId: id } });
  } catch (err) {
    next(err);
  }
}

export async function listTasks(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const items = await prisma.agentTask.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { toolExecutions: { orderBy: { createdAt: "asc" } } },
    });
    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function getTask(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.validated!.params as { id: string };
    const task = await prisma.agentTask.findFirst({
      where: { id, userId: req.user!.id },
      include: { toolExecutions: { orderBy: { createdAt: "asc" } } },
    });
    if (!task) throw new NotFoundError("Task not found");
    res.json({ success: true, data: task });
  } catch (err) {
    next(err);
  }
}

export async function handleCancelTask(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = req.validated!.params as { id: string };
    const updated = await cancelAgentTask(req.user!.id, id);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function handleRetryTask(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = req.validated!.params as { id: string };
    const confirmExternal = Boolean(
      (req.body as { confirmExternal?: boolean } | undefined)?.confirmExternal
    );
    const report = await retryAgentTask(req.user!.id, id, confirmExternal);
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
}

export async function getAgentActivity(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = req.user!.id;
    const [latestTask, recentExecutions, totalTasks, completedTasks, failedTasks] =
      await Promise.all([
        prisma.agentTask.findFirst({
          where: { userId },
          orderBy: { createdAt: "desc" },
          include: { toolExecutions: { orderBy: { createdAt: "asc" } } },
        }),
        prisma.agentToolExecution.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          take: 15,
        }),
        prisma.agentTask.count({ where: { userId } }),
        prisma.agentTask.count({ where: { userId, status: "COMPLETED" } }),
        prisma.agentTask.count({ where: { userId, status: "FAILED" } }),
      ]);

    res.json({
      success: true,
      data: {
        latestTask,
        recentExecutions,
        summary: { totalTasks, completedTasks, failedTasks },
      },
    });
  } catch (err) {
    next(err);
  }
}

export function getAgentTools(_req: Request, res: Response) {
  const tools = Object.values(AGENT_TOOL_REGISTRY).map((t) => ({
    name: t.name,
    description: t.description,
    permissionTier: t.permissionTier,
  }));
  res.json({ success: true, data: { tools } });
}

export async function handleListMemory(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const items = await listAgentMemory(req.user!.id);
    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function handleUpsertMemory(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body = req.validated!.body as z.infer<typeof agentMemoryUpsertSchema>;
    const saved = await upsertAgentMemory(req.user!.id, body);
    res.json({ success: true, data: saved });
  } catch (err) {
    next(err);
  }
}

export async function handleDeleteMemory(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id } = req.validated!.params as { id: string };
    const result = await deleteAgentMemory(req.user!.id, id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getAgentHealth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const [scheduler, dbOk] = await Promise.all([
      getSchedulerStatus(),
      prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    ]);
    res.json({
      success: true,
      data: {
        status: dbOk ? "healthy" : "degraded",
        database: dbOk ? "connected" : "disconnected",
        scheduler,
        toolsRegistered: Object.keys(AGENT_TOOL_REGISTRY).length,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getAgentUsage(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = req.user!.id;
    const [taskCount, toolCounts] = await Promise.all([
      prisma.agentTask.count({ where: { userId } }),
      prisma.agentToolExecution.groupBy({
        by: ["toolName", "status"],
        where: { userId },
        _count: { _all: true },
      }),
    ]);
    res.json({
      success: true,
      data: {
        totalTasks: taskCount,
        toolUsage: toolCounts.map((t) => ({
          toolName: t.toolName,
          status: t.status,
          count: t._count._all,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getAgentSettings(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const settings = await prisma.automationSetting.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id },
      select: {
        agentAutoExecuteExternal: true,
        agentMaxSteps: true,
        autoDiscoverJobs: true,
        autoApplyEnabled: true,
        requireApprovalBeforeApply: true,
        minMatchScore: true,
      },
    });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
}

export async function updateAgentSettings(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body = req.validated!.body as z.infer<typeof agentSettingsSchema>;
    const updated = await prisma.automationSetting.upsert({
      where: { userId: req.user!.id },
      update: body,
      create: { userId: req.user!.id, ...body },
      select: {
        agentAutoExecuteExternal: true,
        agentMaxSteps: true,
        autoDiscoverJobs: true,
        autoApplyEnabled: true,
        requireApprovalBeforeApply: true,
        minMatchScore: true,
      },
    });
    if (typeof body.autoDiscoverJobs === "boolean") {
      await scheduleUserDiscovery(req.user!.id, body.autoDiscoverJobs).catch(
        () => undefined
      );
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}
