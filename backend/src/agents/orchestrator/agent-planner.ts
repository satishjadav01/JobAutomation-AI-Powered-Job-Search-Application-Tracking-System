import { env } from "../../config/env";
import { AGENT_TOOL_REGISTRY } from "./agent-tools";
import type { AgentPlan, AgentUserContext } from "./agent-types";

/**
 * Deterministic multi-step intent router & optional OpenAI tool-calling planner.
 * Never allows arbitrary shell/SQL execution — maps only to allowlisted AGENT_TOOL_REGISTRY.
 */
export async function planAgentExecution(
  prompt: string,
  ctx: AgentUserContext
): Promise<AgentPlan> {
  const lower = prompt.toLowerCase();

  // Optional OpenAI structured planning when OPENAI_API_KEY is present
  if (env.OPENAI_API_KEY && env.NODE_ENV !== "test") {
    try {
      const toolCatalog = Object.values(AGENT_TOOL_REGISTRY).map((t) => ({
        name: t.name,
        description: t.description,
        tier: t.permissionTier,
      }));
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          model: env.OPENAI_MODEL,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `You are the JobPilot AI Central Agent Planner. Return JSON {"intent": string, "steps": [{"toolName": string, "rationale": string, "input": object}]}. Use ONLY toolName from: ${JSON.stringify(toolCatalog)}. Max ${ctx.agentMaxSteps} steps. User skills: ${ctx.skills.slice(0, 10).join(", ")}.`,
            },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw) as AgentPlan;
          if (
            parsed.intent &&
            Array.isArray(parsed.steps) &&
            parsed.steps.length > 0
          ) {
            return {
              intent: parsed.intent,
              steps: parsed.steps
                .filter((s) => Boolean(AGENT_TOOL_REGISTRY[s.toolName]))
                .slice(0, ctx.agentMaxSteps),
            };
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic planner
    }
  }

  // Deterministic intent & multi-step routing
  const steps: AgentPlan["steps"] = [];

  if (/stop.*(sync|discovery|automation)/i.test(lower)) {
    return {
      intent: "STOP_AUTOMATION",
      steps: [
        {
          toolName: "toggle_automation",
          rationale: "Stop automatic 30-minute job synchronization",
          input: { autoDiscoverJobs: false },
        },
      ],
    };
  }

  if (/start.*(sync|discovery|automation)/i.test(lower)) {
    return {
      intent: "START_AUTOMATION",
      steps: [
        {
          toolName: "toggle_automation",
          rationale: "Start automatic 30-minute job synchronization",
          input: { autoDiscoverJobs: true },
        },
      ],
    };
  }

  if (/retry.*failed/i.test(lower)) {
    return {
      intent: "RETRY_FAILED_APPLICATIONS",
      steps: [
        {
          toolName: "retry_failed_applications",
          rationale: "Retry eligible failed or attention-needed applications",
          input: { dryRun: false, limit: 5 },
        },
      ],
    };
  }

  if (/show.*failed|failed application/i.test(lower)) {
    return {
      intent: "INSPECT_FAILED_APPLICATIONS",
      steps: [
        {
          toolName: "retry_failed_applications",
          rationale: "Inspect failed and attention-needed applications",
          input: { dryRun: true, limit: 10 },
        },
      ],
    };
  }

  if (/follow[- ]?up|older than|pending application/i.test(lower)) {
    const daysMatch = lower.match(/(\d+)\s*day/);
    return {
      intent: "FOLLOW_UP_REMINDERS",
      steps: [
        {
          toolName: "followup_reminders",
          rationale: "Find stale pending applications and create follow-up reminders",
          input: { olderThanDays: daysMatch ? Number(daysMatch[1]) : 5 },
        },
      ],
    };
  }

  if (/recruiter|hiring manager|outreach/i.test(lower)) {
    return {
      intent: "RECRUITER_FINDER",
      steps: [
        {
          toolName: "find_recruiters_and_draft",
          rationale: "Find public recruiter contacts and prepare outreach drafts",
          input: { limit: 5 },
        },
      ],
    };
  }

  if (/gmail|inbox|email|interview/i.test(lower)) {
    return {
      intent: "GMAIL_SYNC_AND_ANALYSIS",
      steps: [
        {
          toolName: "sync_and_analyze_gmail",
          rationale: "Sync Gmail messages and detect interview/status updates",
          input: { maxResults: 25 },
        },
      ],
    };
  }

  if (/(find|discover|search).*new.*job.*apply|auto[- ]?apply.*new|find.*and.*apply/i.test(lower)) {
    return {
      intent: "AUTONOMOUS_FIND_AND_APPLY",
      steps: [
        {
          toolName: "discover_jobs",
          rationale: "Discover new worldwide jobs across all configured sources",
          input: { autoQueue: true },
        },
        {
          toolName: "match_and_recommend_jobs",
          rationale: "Match discovered jobs against primary resume & preferences",
          input: { limit: 15 },
        },
        {
          toolName: "apply_eligible_jobs",
          rationale: "Automatically submit applications to eligible high-match jobs",
          input: { limit: 10 },
        },
      ],
    };
  }

  if (/apply.*eligible|auto[- ]?apply/i.test(lower)) {
    return {
      intent: "AUTO_APPLY_ELIGIBLE",
      steps: [
        {
          toolName: "apply_eligible_jobs",
          rationale: "Automatically submit eligible high-match applications",
          input: { limit: 3 },
        },
      ],
    };
  }

  if (/match.*resume|recommend/i.test(lower)) {
    return {
      intent: "MATCH_AND_RECOMMEND",
      steps: [
        {
          toolName: "match_and_recommend_jobs",
          rationale: "Re-score discovered jobs against primary resume & profile",
          input: { limit: 10 },
        },
      ],
    };
  }

  if (/company|companies/i.test(lower) && !/find|search/i.test(lower)) {
    return {
      intent: "COMPANY_INTELLIGENCE",
      steps: [
        {
          toolName: "company_intelligence",
          rationale: "Inspect tracked companies and active openings",
          input: {},
        },
      ],
    };
  }

  if (/report|analytic|last \d+ day|today/i.test(lower) && !/find|search|job/i.test(lower)) {
    const daysMatch = lower.match(/(\d+)\s*day/);
    return {
      intent: "ANALYTICS_REPORT",
      steps: [
        {
          toolName: "analytics_report",
          rationale: "Generate PostgreSQL analytics report",
          input: { days: daysMatch ? Number(daysMatch[1]) : 30 },
        },
        {
          toolName: "system_monitor",
          rationale: "Include worker and sync health snapshot",
          input: {},
        },
      ],
    };
  }

  if (/health|worker|queue|monitor|status/i.test(lower)) {
    return {
      intent: "SYSTEM_MONITOR",
      steps: [
        {
          toolName: "system_monitor",
          rationale: "Check database, BullMQ scheduler, and sync logs",
          input: {},
        },
      ],
    };
  }

  // Default: Global Job Search & Discovery + Matching
  const isRemote = /remote/i.test(lower);
  const roleMatch = lower.match(/(react\.?js|next\.?js|node\.?js|mern|full[- ]?stack|frontend)/i);
  const query = roleMatch ? roleMatch[1] : undefined;

  steps.push({
    toolName: "web_search_jobs",
    rationale: "Search web sources for matching job openings",
    input: { query: prompt, maxResults: 6 },
  });
  steps.push({
    toolName: "discover_jobs",
    rationale: "Synchronize authorized job boards into PostgreSQL",
    input: { autoQueue: false },
  });
  steps.push({
    toolName: "search_stored_jobs",
    rationale: "Return matching stored jobs from PostgreSQL",
    input: {
      ...(query ? { query } : {}),
      ...(isRemote ? { workMode: "REMOTE" } : {}),
      limit: 12,
    },
  });

  return {
    intent: "GLOBAL_JOB_SEARCH",
    steps: steps.slice(0, ctx.agentMaxSteps),
  };
}
