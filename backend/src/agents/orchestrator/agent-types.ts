import { z } from "zod";

export type PermissionTier =
  | "READ"
  | "CONTROLLED_WRITE"
  | "EXTERNAL_SIDE_EFFECT";

export interface AgentUserContext {
  userId: string;
  fullName: string;
  email: string;
  headline: string | null;
  location: string | null;
  targetRole: string | null;
  experienceYears: number;
  skills: string[];
  preferredRoles: string[];
  preferredLocations: string[];
  preferredCountries: string[];
  minMatchScore: number;
  autoDiscoverJobs: boolean;
  autoApplyEnabled: boolean;
  agentAutoExecuteExternal: boolean;
  agentMaxSteps: number;
  memories: Array<{ key: string; category: string; value: string }>;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  permissionTier: PermissionTier;
  parameters: z.ZodTypeAny;
  execute: (
    userId: string,
    input: Record<string, unknown>,
    ctx: AgentUserContext
  ) => Promise<Record<string, unknown>>;
}

export interface AgentPlanStep {
  toolName: string;
  rationale: string;
  input: Record<string, unknown>;
}

export interface AgentPlan {
  intent: string;
  steps: AgentPlanStep[];
}

export interface AgentStepOutcome {
  toolName: string;
  permissionTier: PermissionTier;
  status: "COMPLETED" | "FAILED" | "BLOCKED";
  durationMs: number;
  output?: Record<string, unknown>;
  error?: string;
}

export interface AgentExecutionReport {
  taskId: string;
  conversationId: string;
  intent: string;
  status: "COMPLETED" | "FAILED" | "CANCELLED";
  summary: string;
  steps: AgentStepOutcome[];
  durationMs: number;
}
