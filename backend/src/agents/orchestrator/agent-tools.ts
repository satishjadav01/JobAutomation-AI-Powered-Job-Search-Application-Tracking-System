import { ApplicationStatus } from "@prisma/client";
import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { getSchedulerStatus, scheduleUserDiscovery } from "../../queues/job-discovery.queue";
import { generateRecruiterOutreachEmail } from "../../services/ai/ai-provider";
import { executeAutoApplyForJob } from "../../services/applications/portal-submitter";
import { runJobDiscoveryForUser } from "../../services/discovery/discovery.service";
import { syncGmailMessages } from "../../services/gmail/gmail.service";
import { generateRecommendationsForUser } from "../../services/recommendations/recommendation.service";
import type { AgentToolDefinition } from "./agent-types";

export type WebSearchFetchFn = typeof fetch;
let webSearchFetchOverride: WebSearchFetchFn | null = null;

export function setWebSearchFetchForTests(fn: WebSearchFetchFn | null) {
  webSearchFetchOverride = fn;
}

function normalizeSearchTokens(rawQuery: string): string[] {
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/\b(react\.?js)\b/g, "react")
    .replace(/\b(node\.?js)\b/g, "node")
    .replace(/\b(next\.?js)\b/g, "next")
    .replace(/\b(find|all|jobs|worldwide|posted|today|search|for|in|me|the|a|an|with|developers?)\b/g, " ")
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  return [...new Set(tokens)].slice(0, 5);
}

async function runWebSearch(query: string, maxResults = 8) {
  const httpFetch = webSearchFetchOverride ?? fetch;

  if (env.TAVILY_API_KEY) {
    const res = await httpFetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        api_key: env.TAVILY_API_KEY,
        query,
        max_results: maxResults,
        search_depth: "basic",
      }),
    });
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const json = (await res.json()) as {
      results?: Array<{ title: string; url: string; content: string }>;
    };
    return {
      provider: "tavily",
      results: (json.results ?? []).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.content.slice(0, 300),
        verifiedApplicationUrl: /greenhouse\.io|lever\.co|ashbyhq\.com|jobs\.|careers\./i.test(
          r.url
        ),
      })),
    };
  }

  if (env.BRAVE_SEARCH_API_KEY) {
    const res = await httpFetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`,
      {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": env.BRAVE_SEARCH_API_KEY,
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
    const json = (await res.json()) as {
      web?: { results?: Array<{ title: string; url: string; description: string }> };
    };
    return {
      provider: "brave",
      results: (json.web?.results ?? []).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.description.slice(0, 300),
        verifiedApplicationUrl: /greenhouse\.io|lever\.co|ashbyhq\.com|jobs\.|careers\./i.test(
          r.url
        ),
      })),
    };
  }

  // Live public job & web search fallback (no API key required)
  const tokens = normalizeSearchTokens(query);
  const searchTerm = tokens.join(" ") || query.slice(0, 60);
  const results: Array<{
    title: string;
    company?: string;
    url: string;
    snippet: string;
    location?: string;
    source: string;
    verifiedApplicationUrl: boolean;
  }> = [];

  const [remotiveRes, arbeitnowRes, hnRes] = await Promise.allSettled([
    httpFetch(
      `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(searchTerm)}&limit=${maxResults}`,
      { signal: AbortSignal.timeout(8_000) }
    ),
    httpFetch("https://www.arbeitnow.com/api/job-board-api", {
      signal: AbortSignal.timeout(8_000),
    }),
    httpFetch(
      `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`${searchTerm} hiring`)}&tags=story&hitsPerPage=6`,
      { signal: AbortSignal.timeout(8_000) }
    ),
  ]);

  if (remotiveRes.status === "fulfilled" && remotiveRes.value.ok) {
    const data = (await remotiveRes.value.json()) as {
      jobs?: Array<{
        title?: string;
        company_name?: string;
        url?: string;
        candidate_required_location?: string;
        description?: string;
      }>;
    };
    for (const j of (data.jobs ?? []).slice(0, Math.ceil(maxResults / 2))) {
      if (!j.title || !j.url) continue;
      results.push({
        title: `${j.title}${j.company_name ? ` — ${j.company_name}` : ""}`,
        company: j.company_name,
        url: j.url,
        location: j.candidate_required_location || "Remote",
        snippet: (j.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220),
        source: "Remotive",
        verifiedApplicationUrl: true,
      });
    }
  }

  if (arbeitnowRes.status === "fulfilled" && arbeitnowRes.value.ok) {
    const data = (await arbeitnowRes.value.json()) as {
      data?: Array<{
        title?: string;
        company_name?: string;
        url?: string;
        location?: string;
        description?: string;
      }>;
    };
    const matched = (data.data ?? []).filter((j) => {
      if (tokens.length === 0) return true;
      const hay = `${j.title ?? ""} ${j.description ?? ""}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
    for (const j of matched.slice(0, Math.ceil(maxResults / 2))) {
      if (!j.title || !j.url) continue;
      results.push({
        title: `${j.title}${j.company_name ? ` — ${j.company_name}` : ""}`,
        company: j.company_name,
        url: j.url,
        location: j.location || "Worldwide",
        snippet: (j.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220),
        source: "Arbeitnow",
        verifiedApplicationUrl: true,
      });
    }
  }

  if (hnRes.status === "fulfilled" && hnRes.value.ok && results.length < maxResults) {
    const data = (await hnRes.value.json()) as {
      hits?: Array<{ title?: string; url?: string; objectID?: string }>;
    };
    for (const h of data.hits ?? []) {
      if (!h.title) continue;
      const url = h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : "");
      if (!url) continue;
      results.push({
        title: h.title,
        url,
        snippet: "Hacker News hiring / tech discussion result",
        source: "Hacker News",
        verifiedApplicationUrl: /greenhouse\.io|lever\.co|ashbyhq\.com|jobs\.|careers\./i.test(url),
      });
    }
  }

  return {
    provider: "live-public-web",
    query: searchTerm,
    count: results.slice(0, maxResults).length,
    results: results.slice(0, maxResults),
  };
}

export const AGENT_TOOL_REGISTRY: Record<string, AgentToolDefinition> = {
  web_search_jobs: {
    name: "web_search_jobs",
    description:
      "Search the web via Tavily/Brave for worldwide jobs, company career pages, or public hiring announcements.",
    permissionTier: "READ",
    parameters: z.object({
      query: z.string().min(2).max(200),
      maxResults: z.coerce.number().int().min(1).max(15).default(8),
    }),
    async execute(_userId, input) {
      const { query, maxResults } = input as { query: string; maxResults: number };
      return runWebSearch(query, maxResults ?? 8);
    },
  },

  discover_jobs: {
    name: "discover_jobs",
    description:
      "Run job discovery across Greenhouse, Lever, Ashby, Adzuna, Remotive, Arbeitnow, USAJOBS, and Jooble and store new jobs in PostgreSQL.",
    permissionTier: "CONTROLLED_WRITE",
    parameters: z.object({
      autoQueue: z.boolean().default(false),
    }),
    async execute(userId, input) {
      const { autoQueue } = input as { autoQueue?: boolean };
      const summary = await runJobDiscoveryForUser(userId, {
        triggerType: "MANUAL",
        autoQueue: Boolean(autoQueue),
      });
      return {
        syncLogId: summary.syncLogId,
        totalFetched: summary.totalFetched,
        newJobsInserted: summary.newJobsInserted,
        jobsUpdated: summary.jobsUpdated,
        duplicatesSkipped: summary.duplicatesSkipped,
        last24HoursCount: summary.last24HoursCount,
      };
    },
  },

  search_stored_jobs: {
    name: "search_stored_jobs",
    description:
      "Search and filter discovered jobs in PostgreSQL by role, location, workMode, or posted window.",
    permissionTier: "READ",
    parameters: z.object({
      query: z.string().optional(),
      location: z.string().optional(),
      workMode: z.enum(["REMOTE", "HYBRID", "ONSITE"]).optional(),
      limit: z.coerce.number().int().min(1).max(50).default(15),
    }),
    async execute(userId, input) {
      const { query, location, workMode, limit } = input as {
        query?: string;
        location?: string;
        workMode?: "REMOTE" | "HYBRID" | "ONSITE";
        limit?: number;
      };
      const tokens = query ? normalizeSearchTokens(query) : [];
      const jobs = await prisma.job.findMany({
        where: {
          userId,
          isExpired: false,
          ...(workMode ? { workMode } : {}),
          ...(location
            ? { location: { contains: location, mode: "insensitive" } }
            : {}),
          ...(tokens.length > 0
            ? {
                OR: tokens.flatMap((token) => [
                  { title: { contains: token, mode: "insensitive" as const } },
                  { description: { contains: token, mode: "insensitive" as const } },
                  { company: { name: { contains: token, mode: "insensitive" as const } } },
                ]),
              }
            : query
              ? {
                  OR: [
                    { title: { contains: query, mode: "insensitive" } },
                    { description: { contains: query, mode: "insensitive" } },
                    { company: { name: { contains: query, mode: "insensitive" } } },
                  ],
                }
              : {}),
        },
        select: {
          id: true,
          title: true,
          location: true,
          country: true,
          workMode: true,
          source: true,
          sourceUrl: true,
          postedAt: true,
          company: { select: { name: true } },
          jobMatches: { where: { userId }, select: { matchScore: true }, take: 1 },
        },
        orderBy: { postedAt: "desc" },
        take: limit ?? 15,
      });
      return { count: jobs.length, jobs };
    },
  },

  match_and_recommend_jobs: {
    name: "match_and_recommend_jobs",
    description:
      "Re-score discovered jobs against the user's latest resume and profile, returning top recommendations.",
    permissionTier: "CONTROLLED_WRITE",
    parameters: z.object({
      limit: z.coerce.number().int().min(1).max(20).default(10),
    }),
    async execute(userId, input) {
      const { limit } = input as { limit?: number };
      const refreshed = await generateRecommendationsForUser(userId);
      const top = await prisma.jobRecommendation.findMany({
        where: { userId, isDismissed: false, job: { isExpired: false } },
        select: {
          id: true,
          score: true,
          category: true,
          explanation: true,
          missingSkills: true,
          job: {
            select: {
              id: true,
              title: true,
              location: true,
              workMode: true,
              sourceUrl: true,
              company: { select: { name: true } },
            },
          },
        },
        orderBy: { score: "desc" },
        take: limit ?? 10,
      });
      return {
        generated: refreshed.generated,
        updated: refreshed.updated,
        topCount: top.length,
        top,
      };
    },
  },

  company_intelligence: {
    name: "company_intelligence",
    description:
      "Research companies in the workspace, their active job openings, and public website metadata.",
    permissionTier: "READ",
    parameters: z.object({
      companyName: z.string().optional(),
    }),
    async execute(userId, input) {
      const { companyName } = input as { companyName?: string };
      const companies = await prisma.company.findMany({
        where: {
          jobs: { some: { userId } },
          ...(companyName
            ? { name: { contains: companyName, mode: "insensitive" } }
            : {}),
        },
        select: {
          id: true,
          name: true,
          website: true,
          industry: true,
          location: true,
          _count: { select: { jobs: true } },
        },
        take: 15,
      });
      return { count: companies.length, companies };
    },
  },

  find_recruiters_and_draft: {
    name: "find_recruiters_and_draft",
    description:
      "Find publicly listed recruiter emails on applied/discovered jobs and prepare personalized outreach drafts.",
    permissionTier: "CONTROLLED_WRITE",
    parameters: z.object({
      limit: z.coerce.number().int().min(1).max(10).default(5),
    }),
    async execute(userId, input, ctx) {
      const { limit } = input as { limit?: number };
      const apps = await prisma.application.findMany({
        where: { userId, recruiterEmail: { not: null } },
        select: {
          id: true,
          companyName: true,
          jobTitle: true,
          recruiterEmail: true,
          status: true,
        },
        take: limit ?? 5,
      });

      const drafts = [];
      for (const app of apps) {
        const draft = await generateRecruiterOutreachEmail({
          candidateName: ctx.fullName,
          resumeSkills: ctx.skills.slice(0, 8),
          experienceLabel: `${ctx.experienceYears}+ years`,
          jobTitle: app.jobTitle ?? "Software Developer",
          companyName: app.companyName ?? "Company",
          jobLocation: ctx.location ?? "India",
          matchedSkills: ctx.skills.slice(0, 5),
          hasAttachment: true,
        });
        drafts.push({
          applicationId: app.id,
          companyName: app.companyName,
          recruiterEmail: app.recruiterEmail,
          subject: draft.subject,
        });
      }
      return { foundRecruiters: apps.length, drafts };
    },
  },

  apply_eligible_jobs: {
    name: "apply_eligible_jobs",
    description:
      "Automatically submit eligible high-match jobs on supported portals (Greenhouse, Lever, Recruiter Email).",
    permissionTier: "EXTERNAL_SIDE_EFFECT",
    parameters: z.object({
      limit: z.coerce.number().int().min(1).max(10).default(3),
    }),
    async execute(userId, input, ctx) {
      const { limit } = input as { limit?: number };
      const matches = await prisma.jobMatch.findMany({
        where: {
          userId,
          matchScore: { gte: ctx.minMatchScore },
          job: { isExpired: false, applications: { none: { userId } } },
        },
        orderBy: { matchScore: "desc" },
        take: limit ?? 3,
      });

      const results = [];
      for (const m of matches) {
        const res = await executeAutoApplyForJob({
          userId,
          jobId: m.jobId,
          matchScore: m.matchScore,
          matchedSkills: m.matchedSkills,
          missingSkills: m.missingSkills,
        });
        results.push(res);
      }
      return { attempted: results.length, results };
    },
  },

  sync_and_analyze_gmail: {
    name: "sync_and_analyze_gmail",
    description:
      "Synchronize connected Gmail inbox, classify recruiter responses, detect interviews, and update application statuses.",
    permissionTier: "READ",
    parameters: z.object({
      maxResults: z.coerce.number().int().min(1).max(100).default(25),
    }),
    async execute(userId, input) {
      const { maxResults } = input as { maxResults?: number };
      const conn = await prisma.gmailConnection.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!conn) {
        return {
          connected: false,
          message: "Gmail is not connected yet. Connect Gmail in /emails.",
        };
      }
      const sync = await syncGmailMessages(userId, maxResults ?? 25, "ALL_MAIL");
      return { connected: true, ...sync };
    },
  },

  followup_reminders: {
    name: "followup_reminders",
    description:
      "Identify pending/applied applications older than N days without responses and log follow-up reminders.",
    permissionTier: "CONTROLLED_WRITE",
    parameters: z.object({
      olderThanDays: z.coerce.number().int().min(1).max(60).default(5),
    }),
    async execute(userId, input) {
      const { olderThanDays } = input as { olderThanDays?: number };
      const cutoff = new Date(
        Date.now() - (olderThanDays ?? 5) * 24 * 60 * 60 * 1000
      );
      const staleApps = await prisma.application.findMany({
        where: {
          userId,
          status: { in: [ApplicationStatus.APPLIED, ApplicationStatus.UNDER_REVIEW] },
          appliedAt: { lt: cutoff },
        },
        select: {
          id: true,
          companyName: true,
          jobTitle: true,
          recruiterEmail: true,
          appliedAt: true,
        },
        take: 15,
      });

      for (const app of staleApps) {
        await prisma.applicationLog.create({
          data: {
            userId,
            applicationId: app.id,
            category: "RESPONSE",
            title: `Follow-up reminder: ${app.companyName ?? "Employer"}`,
            description: `Application for ${app.jobTitle ?? "role"} has been pending > ${olderThanDays ?? 5} days.`,
            status: "ATTENTION",
          },
        });
      }

      return {
        pendingCount: staleApps.length,
        applications: staleApps,
      };
    },
  },

  retry_failed_applications: {
    name: "retry_failed_applications",
    description:
      "Show or retry eligible FAILED or NEEDS_ATTENTION applications.",
    permissionTier: "EXTERNAL_SIDE_EFFECT",
    parameters: z.object({
      dryRun: z.boolean().default(false),
      limit: z.coerce.number().int().min(1).max(10).default(5),
    }),
    async execute(userId, input) {
      const { dryRun, limit } = input as { dryRun?: boolean; limit?: number };
      const failed = await prisma.application.findMany({
        where: {
          userId,
          status: {
            in: [ApplicationStatus.FAILED, ApplicationStatus.NEEDS_ATTENTION],
          },
        },
        include: {
          job: { include: { jobMatches: { where: { userId }, take: 1 } } },
        },
        take: limit ?? 5,
      });

      if (dryRun) {
        return {
          failedCount: failed.length,
          items: failed.map((f) => ({
            id: f.id,
            companyName: f.companyName,
            jobTitle: f.jobTitle,
            status: f.status,
            failureReason: f.failureReason,
          })),
        };
      }

      const retried = [];
      for (const app of failed) {
        const match = app.job.jobMatches[0];
        const res = await executeAutoApplyForJob({
          userId,
          jobId: app.jobId,
          retryApplicationId: app.id,
          matchScore: match?.matchScore ?? app.matchScore ?? 80,
          matchedSkills: match?.matchedSkills ?? [],
          missingSkills: match?.missingSkills ?? [],
        });
        retried.push(res);
      }
      return { retriedCount: retried.length, results: retried };
    },
  },

  analytics_report: {
    name: "analytics_report",
    description:
      "Generate a real PostgreSQL report of jobs discovered, applications submitted, interviews, rejections, and failed tasks.",
    permissionTier: "READ",
    parameters: z.object({
      days: z.coerce.number().int().min(1).max(365).default(30),
    }),
    async execute(userId, input) {
      const { days } = input as { days?: number };
      const cutoff = new Date(
        Date.now() - (days ?? 30) * 24 * 60 * 60 * 1000
      );
      const [jobsCount, apps, syncLogs, interviews] = await Promise.all([
        prisma.job.count({ where: { userId, postedAt: { gte: cutoff } } }),
        prisma.application.groupBy({
          by: ["status"],
          where: { userId, appliedAt: { gte: cutoff } },
          _count: { _all: true },
        }),
        prisma.jobSyncLog.count({
          where: { userId, startedAt: { gte: cutoff } },
        }),
        prisma.interview.count({
          where: { userId, createdAt: { gte: cutoff } },
        }),
      ]);

      const byStatus: Record<string, number> = {};
      let totalApps = 0;
      for (const row of apps) {
        byStatus[row.status] = row._count._all;
        totalApps += row._count._all;
      }

      return {
        windowDays: days ?? 30,
        jobsDiscovered: jobsCount,
        syncRuns: syncLogs,
        totalApplications: totalApps,
        interviews,
        byStatus,
      };
    },
  },

  system_monitor: {
    name: "system_monitor",
    description:
      "Monitor PostgreSQL, BullMQ worker status, recent JobSyncLog runs, and failed/stuck applications.",
    permissionTier: "READ",
    parameters: z.object({}),
    async execute(userId) {
      const [scheduler, latestSync, failedApps, stuckApps] = await Promise.all([
        getSchedulerStatus(),
        prisma.jobSyncLog.findFirst({
          where: { userId },
          orderBy: { startedAt: "desc" },
        }),
        prisma.application.count({
          where: {
            userId,
            status: {
              in: [ApplicationStatus.FAILED, ApplicationStatus.NEEDS_ATTENTION],
            },
          },
        }),
        prisma.application.count({
          where: { userId, status: ApplicationStatus.APPLYING },
        }),
      ]);
      return {
        scheduler,
        latestSync,
        failedOrAttentionApps: failedApps,
        stuckApplyingApps: stuckApps,
      };
    },
  },

  toggle_automation: {
    name: "toggle_automation",
    description:
      "Start or stop automatic 30-minute job synchronization or auto-apply workflows.",
    permissionTier: "EXTERNAL_SIDE_EFFECT",
    parameters: z.object({
      autoDiscoverJobs: z.boolean(),
      autoApplyEnabled: z.boolean().optional(),
    }),
    async execute(userId, input) {
      const { autoDiscoverJobs, autoApplyEnabled } = input as {
        autoDiscoverJobs: boolean;
        autoApplyEnabled?: boolean;
      };
      const updated = await prisma.automationSetting.upsert({
        where: { userId },
        update: {
          autoDiscoverJobs,
          ...(autoApplyEnabled !== undefined ? { autoApplyEnabled } : {}),
        },
        create: {
          userId,
          autoDiscoverJobs,
          autoApplyEnabled: autoApplyEnabled ?? false,
        },
      });
      const scheduler = await scheduleUserDiscovery(
        userId,
        autoDiscoverJobs
      ).catch(() => getSchedulerStatus());
      return { settings: updated, scheduler };
    },
  },
};
