import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { checkToolPermission } from "./agent-permissions";
import { AGENT_TOOL_REGISTRY } from "./agent-tools";
import type {
  AgentPlan,
  AgentStepOutcome,
  AgentUserContext,
} from "./agent-types";

export async function executeAgentPlan(params: {
  taskId: string;
  userId: string;
  plan: AgentPlan;
  ctx: AgentUserContext;
  confirmExternal?: boolean;
}): Promise<{
  status: "COMPLETED" | "FAILED" | "CANCELLED";
  steps: AgentStepOutcome[];
  summary: string;
}> {
  const outcomes: AgentStepOutcome[] = [];
  const maxSteps = Math.min(params.ctx.agentMaxSteps, 8);

  for (const step of params.plan.steps.slice(0, maxSteps)) {
    // Check cooperative cancellation before each step
    const currentTask = await prisma.agentTask.findUnique({
      where: { id: params.taskId },
      select: { status: true },
    });
    if (currentTask?.status === "CANCELLED") {
      return {
        status: "CANCELLED",
        steps: outcomes,
        summary: "Task cancelled by user before completing remaining steps.",
      };
    }

    const tool = AGENT_TOOL_REGISTRY[step.toolName];
    if (!tool) continue;

    const perm = checkToolPermission({
      toolName: tool.name,
      tier: tool.permissionTier,
      ctx: params.ctx,
      confirmExternal: params.confirmExternal,
    });

    if (!perm.allowed) {
      await prisma.agentToolExecution.create({
        data: {
          taskId: params.taskId,
          userId: params.userId,
          toolName: tool.name,
          permissionTier: tool.permissionTier,
          status: "BLOCKED",
          input: step.input as Prisma.InputJsonValue,
          error: perm.reason,
          durationMs: 0,
        },
      });
      outcomes.push({
        toolName: tool.name,
        permissionTier: tool.permissionTier,
        status: "BLOCKED",
        durationMs: 0,
        error: perm.reason,
      });
      continue;
    }

    const stepStart = Date.now();
    try {
      const validatedInput = tool.parameters.parse(step.input ?? {});
      const output = await tool.execute(
        params.userId,
        validatedInput as Record<string, unknown>,
        params.ctx
      );
      const durationMs = Date.now() - stepStart;

      await prisma.agentToolExecution.create({
        data: {
          taskId: params.taskId,
          userId: params.userId,
          toolName: tool.name,
          permissionTier: tool.permissionTier,
          status: "COMPLETED",
          input: validatedInput as Prisma.InputJsonValue,
          output: output as Prisma.InputJsonValue,
          durationMs,
        },
      });

      outcomes.push({
        toolName: tool.name,
        permissionTier: tool.permissionTier,
        status: "COMPLETED",
        durationMs,
        output,
      });
    } catch (err) {
      const durationMs = Date.now() - stepStart;
      const errMsg = err instanceof Error ? err.message : String(err);

      await prisma.agentToolExecution.create({
        data: {
          taskId: params.taskId,
          userId: params.userId,
          toolName: tool.name,
          permissionTier: tool.permissionTier,
          status: "FAILED",
          input: step.input as Prisma.InputJsonValue,
          error: errMsg.slice(0, 500),
          durationMs,
        },
      });

      outcomes.push({
        toolName: tool.name,
        permissionTier: tool.permissionTier,
        status: "FAILED",
        durationMs,
        error: errMsg,
      });
    }
  }

  const completed = outcomes.filter((o) => o.status === "COMPLETED").length;
  const blocked = outcomes.filter((o) => o.status === "BLOCKED").length;
  const failed = outcomes.filter((o) => o.status === "FAILED").length;

  const summaryParts = [
    `Executed ${params.plan.intent.replace(/_/g, " ")} (${completed} succeeded${blocked ? `, ${blocked} blocked by permissions` : ""}${failed ? `, ${failed} failed` : ""}).`,
  ];
  for (const o of outcomes) {
    if (o.status === "BLOCKED" && o.error) {
      summaryParts.push(o.error);
    } else if (o.status === "COMPLETED" && o.output) {
      const keys = Object.entries(o.output)
        .filter(([, v]) => typeof v === "number" || typeof v === "string" || typeof v === "boolean")
        .map(([k, v]) => `${k}: ${v}`)
        .slice(0, 5);
      if (keys.length > 0) {
        summaryParts.push(`• ${o.toolName}: ${keys.join(", ")}`);
      }
      const list = (o.output.results ?? o.output.jobs) as
        | Array<{ title?: string; company?: string | { name?: string }; url?: string; sourceUrl?: string; location?: string }>
        | undefined;
      if (Array.isArray(list) && list.length > 0) {
        for (const item of list.slice(0, 5)) {
          const companyName =
            typeof item.company === "string"
              ? item.company
              : item.company?.name;
          const loc = item.location ? ` (${item.location})` : "";
          const link = item.url ?? item.sourceUrl ?? "";
          summaryParts.push(
            `  - ${item.title ?? "Role"}${companyName ? ` @ ${companyName}` : ""}${loc}${link ? ` — ${link}` : ""}`
          );
        }
      }
    }
  }

  return {
    status: completed === 0 && failed > 0 ? "FAILED" : "COMPLETED",
    steps: outcomes,
    summary: summaryParts.join("\n"),
  };
}
