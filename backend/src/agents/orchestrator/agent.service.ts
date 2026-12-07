import { Prisma } from "@prisma/client";
import { NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { buildAgentUserContext } from "./agent-context";
import { executeAgentPlan } from "./agent-executor";
import { planAgentExecution } from "./agent-planner";
import type { AgentExecutionReport, AgentPlan } from "./agent-types";

export async function runAgentChat(params: {
  userId: string;
  message: string;
  conversationId?: string;
  confirmExternal?: boolean;
}): Promise<AgentExecutionReport> {
  const startedAt = Date.now();
  const ctx = await buildAgentUserContext(params.userId);

  let conversationId = params.conversationId;
  if (conversationId) {
    const existingConv = await prisma.agentConversation.findFirst({
      where: { id: conversationId, userId: params.userId },
      select: { id: true },
    });
    if (!existingConv) {
      throw new NotFoundError("Agent conversation not found");
    }
  } else {
    const conv = await prisma.agentConversation.create({
      data: {
        userId: params.userId,
        title: params.message.trim().slice(0, 60) || "Agent Session",
      },
    });
    conversationId = conv.id;
  }

  await prisma.agentMessage.create({
    data: {
      conversationId,
      userId: params.userId,
      role: "user",
      content: params.message.trim(),
    },
  });

  const plan = await planAgentExecution(params.message, ctx);

  const task = await prisma.agentTask.create({
    data: {
      userId: params.userId,
      conversationId,
      intent: plan.intent,
      prompt: params.message.trim(),
      status: "RUNNING",
      plan: plan as unknown as Prisma.InputJsonValue,
      startedAt: new Date(),
    },
  });

  const exec = await executeAgentPlan({
    taskId: task.id,
    userId: params.userId,
    plan,
    ctx,
    confirmExternal: params.confirmExternal,
  });

  const durationMs = Date.now() - startedAt;

  await prisma.agentTask.update({
    where: { id: task.id },
    data: {
      status: exec.status,
      stepsExecuted: exec.steps.length,
      durationMs,
      completedAt: new Date(),
      result: { summary: exec.summary, steps: exec.steps } as unknown as Prisma.InputJsonValue,
    },
  });

  await prisma.agentMessage.create({
    data: {
      conversationId,
      userId: params.userId,
      role: "assistant",
      content: exec.summary,
      toolCalls: exec.steps as unknown as Prisma.InputJsonValue,
    },
  });

  await prisma.agentConversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });

  return {
    taskId: task.id,
    conversationId,
    intent: plan.intent,
    status: exec.status,
    summary: exec.summary,
    steps: exec.steps,
    durationMs,
  };
}

export async function cancelAgentTask(userId: string, taskId: string) {
  const existing = await prisma.agentTask.findFirst({
    where: { id: taskId, userId },
  });
  if (!existing) throw new NotFoundError("Agent task not found");

  return prisma.agentTask.update({
    where: { id: taskId },
    data: { status: "CANCELLED", completedAt: new Date() },
  });
}

export async function retryAgentTask(
  userId: string,
  taskId: string,
  confirmExternal?: boolean
): Promise<AgentExecutionReport> {
  const existing = await prisma.agentTask.findFirst({
    where: { id: taskId, userId },
  });
  if (!existing) throw new NotFoundError("Agent task not found");

  const ctx = await buildAgentUserContext(userId);
  const plan = (existing.plan as unknown as AgentPlan | null) ??
    (await planAgentExecution(existing.prompt, ctx));

  const startedAt = Date.now();
  await prisma.agentTask.update({
    where: { id: taskId },
    data: { status: "RUNNING", error: null, startedAt: new Date() },
  });

  const exec = await executeAgentPlan({
    taskId,
    userId,
    plan,
    ctx,
    confirmExternal,
  });

  const durationMs = Date.now() - startedAt;
  await prisma.agentTask.update({
    where: { id: taskId },
    data: {
      status: exec.status,
      stepsExecuted: exec.steps.length,
      durationMs,
      completedAt: new Date(),
      result: { summary: exec.summary, steps: exec.steps } as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    taskId,
    conversationId: existing.conversationId ?? "",
    intent: existing.intent,
    status: exec.status,
    summary: exec.summary,
    steps: exec.steps,
    durationMs,
  };
}
