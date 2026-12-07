import { Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { buildAgentUserContext } from "./agent-context";
import { executeAgentPlan } from "./agent-executor";
import { planAgentExecution } from "./agent-planner";
import type { AgentExecutionReport, AgentPlan, AgentStepOutcome } from "./agent-types";

async function synthesizeAgentSummary(params: {
  prompt: string;
  plan: AgentPlan;
  steps: AgentStepOutcome[];
  fallbackSummary: string;
}): Promise<string> {
  if (!env.OPENAI_API_KEY || env.NODE_ENV === "test") {
    return params.fallbackSummary;
  }

  try {
    const compactSteps = params.steps.map((s) => ({
      toolName: s.toolName,
      status: s.status,
      error: s.error,
      output: s.output ? JSON.stringify(s.output).slice(0, 2500) : undefined,
    }));

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are JobPilot AI's Central Autonomous Agent. Summarize ONLY the facts, numbers, job titles, companies, and URLs returned in the tool outputs. Never invent jobs, URLs, or metrics. Keep it clear, concise, and actionable.",
          },
          {
            role: "user",
            content: `User request: ${params.prompt}\nIntent: ${params.plan.intent}\nTool results: ${JSON.stringify(compactSteps)}`,
          },
        ],
      }),
    });

    if (!res.ok) return params.fallbackSummary;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || params.fallbackSummary;
  } catch {
    return params.fallbackSummary;
  }
}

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

  const finalSummary = await synthesizeAgentSummary({
    prompt: params.message,
    plan,
    steps: exec.steps,
    fallbackSummary: exec.summary,
  });

  const durationMs = Date.now() - startedAt;

  await prisma.agentTask.update({
    where: { id: task.id },
    data: {
      status: exec.status,
      stepsExecuted: exec.steps.length,
      durationMs,
      completedAt: new Date(),
      result: { summary: finalSummary, steps: exec.steps } as unknown as Prisma.InputJsonValue,
    },
  });

  await prisma.agentMessage.create({
    data: {
      conversationId,
      userId: params.userId,
      role: "assistant",
      content: finalSummary,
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
    summary: finalSummary,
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
