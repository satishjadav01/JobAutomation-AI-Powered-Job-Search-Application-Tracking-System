import type { AgentUserContext, PermissionTier } from "./agent-types";

export interface PermissionDecision {
  allowed: boolean;
  reason?: string;
}

/**
 * Enforces 3-tier server-side authorization for every agent tool call:
 * - READ & CONTROLLED_WRITE: allowed for authenticated user's own workspace.
 * - EXTERNAL_SIDE_EFFECT: requires explicit user opt-in (`agentAutoExecuteExternal` or `confirmExternal: true`).
 */
export function checkToolPermission(params: {
  toolName: string;
  tier: PermissionTier;
  ctx: AgentUserContext;
  confirmExternal?: boolean;
}): PermissionDecision {
  if (params.tier === "READ" || params.tier === "CONTROLLED_WRITE") {
    return { allowed: true };
  }

  if (params.ctx.agentAutoExecuteExternal || params.confirmExternal) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Blocked "${params.toolName}" (${params.tier}): enable "Agent External Actions" in Agent Settings or pass confirmExternal=true to authorize submissions, emails, or workflow changes.`,
  };
}
