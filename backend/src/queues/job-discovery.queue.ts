import { Queue, Worker, type Job as BullJob } from "bullmq";
import IORedis, { type RedisOptions } from "ioredis";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import {
  formatCronFrequencyLabel,
  getNextCronDate,
  normalizeTimezone,
} from "../lib/timezone";
import {
  runJobDiscoveryForUser,
  type DiscoveryOptions,
} from "../services/discovery/discovery.service";
import { executeAutoApplyForJob } from "../services/applications/portal-submitter";
import { syncGmailMessages } from "../services/gmail/gmail.service";
import { generateRecommendationsForUser } from "../services/recommendations/recommendation.service";
import { runAgentChat } from "../agents/orchestrator/agent.service";

export interface SchedulerStatus {
  available: boolean;
  status: "connected" | "unavailable";
  workerStatus: "running" | "idle" | "unavailable";
  queueName: string;
  gmailQueueName: string;
  cron: string;
  gmailSyncCron: string;
  timezone: string;
  frequencyLabel: string;
  activeSchedulersCount: number;
  activeGmailSchedulersCount: number;
  failedJobsCount: number;
  nextRunAt: Date | null;
  reason?: string;
}

interface DiscoveryJobPayload {
  userId: string;
  triggerType: "MANUAL" | "SCHEDULED";
}

export interface JobSchedulerTarget {
  userId: string;
  cronPattern: string;
  timezone: string;
}

export interface SchedulerQueueAdapter {
  getJobSchedulers(): Promise<
    Array<{ id?: string | null; pattern?: string | null; tz?: string | null; next?: number }>
  >;
  upsertJobScheduler(
    schedulerId: string,
    repeatOpts: { pattern: string; tz: string },
    jobTemplate: {
      name: string;
      data: DiscoveryJobPayload;
      opts: {
        attempts: number;
        backoff: { type: "exponential"; delay: number };
        removeOnComplete: number;
        removeOnFail: number;
      };
    }
  ): Promise<unknown>;
  removeJobScheduler(schedulerId: string): Promise<unknown>;
}

const QUEUE_NAME = "job-discovery";
const MATCHING_QUEUE_NAME = "job-matching";
const AUTO_APPLY_QUEUE_NAME = "auto-apply";
const TRACKING_QUEUE_NAME = "application-tracking";
const EXPIRATION_QUEUE_NAME = "job-expiration";
const RECOMMENDATION_QUEUE_NAME = "job-recommendation";
const AGENT_QUEUE_NAME = "agent-tasks";
const GMAIL_QUEUE_NAME = "gmail-sync";
const DEFAULT_CRON = env.DISCOVERY_CRON || "*/2 * * * *";
const DEFAULT_GMAIL_CRON = env.GMAIL_SYNC_CRON || "*/5 * * * *";
const DEFAULT_TIMEZONE = normalizeTimezone(env.APP_TIMEZONE, "Asia/Kolkata");

interface AutoApplyJobPayload {
  userId: string;
  jobId: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
}

interface TrackingJobPayload {
  userId: string;
}

let redisClient: IORedis | null = null;
let discoveryQueue: Queue<DiscoveryJobPayload> | null = null;
let discoveryWorker: Worker<DiscoveryJobPayload> | null = null;
let matchingQueue: Queue<DiscoveryJobPayload> | null = null;
let matchingWorker: Worker<DiscoveryJobPayload> | null = null;
let autoApplyQueue: Queue<AutoApplyJobPayload> | null = null;
let autoApplyWorker: Worker<AutoApplyJobPayload> | null = null;
let trackingQueue: Queue<TrackingJobPayload> | null = null;
let trackingWorker: Worker<TrackingJobPayload> | null = null;
let expirationQueue: Queue<TrackingJobPayload> | null = null;
let expirationWorker: Worker<TrackingJobPayload> | null = null;
let recommendationQueue: Queue<TrackingJobPayload> | null = null;
let recommendationWorker: Worker<TrackingJobPayload> | null = null;
let agentQueue: Queue<{ userId: string; message: string; conversationId?: string }> | null = null;
let agentWorker: Worker<{ userId: string; message: string; conversationId?: string }> | null = null;
let gmailSyncQueue: Queue<DiscoveryJobPayload> | null = null;
let gmailSyncWorker: Worker<DiscoveryJobPayload> | null = null;

export function buildSchedulerId(userId: string): string {
  return `user-discovery-${userId}`;
}

export function buildGmailSchedulerId(userId: string): string {
  return `user-gmail-sync-${userId}`;
}

function buildRedisOptions(redisUrl: string): RedisOptions {
  const isTls = redisUrl.trim().toLowerCase().startsWith("rediss://");
  return {
    maxRetriesPerRequest: null,
    enableReadyCheck: !isTls,
    ...(isTls ? { tls: {} } : {}),
  };
}

export async function executeHourlyAutomationCycle(
  userId: string,
  triggerType: "MANUAL" | "SCHEDULED" = "SCHEDULED",
  discoveryOptions?: Omit<DiscoveryOptions, "triggerType">
) {
  const discoverySummary = await runJobDiscoveryForUser(userId, {
    ...discoveryOptions,
    triggerType,
  });

  const gmailConnection = await prisma.gmailConnection.findUnique({
    where: { userId },
    select: { id: true },
  });

  let gmailSync: {
    syncedCount: number;
    skippedDuplicates: number;
    autoUpdatedApplications: number;
  } | null = null;

  if (gmailConnection) {
    try {
      const result = await syncGmailMessages(userId, 50, "ALL_MAIL");
      gmailSync = {
        syncedCount: result.syncedCount,
        skippedDuplicates: result.skippedDuplicates,
        autoUpdatedApplications: result.autoUpdatedApplications,
      };
    } catch (err) {
      await prisma.applicationLog
        .create({
          data: {
            userId,
            category: "SYSTEM",
            title: "Hourly Gmail inbox sync skipped due to error",
            description:
              err instanceof Error ? err.message.slice(0, 400) : String(err),
            status: "ATTENTION",
          },
        })
        .catch(() => undefined);
    }
  }

  return { discoverySummary, gmailSync };
}

/**
 * Idempotently reconciles BullMQ Job Schedulers so server or Redis restarts
 * never accumulate duplicate recurring jobs or retain stale schedules.
 */
export async function reconcileBullMqSchedulers(
  queue: SchedulerQueueAdapter,
  targets: JobSchedulerTarget[],
  options?: {
    idBuilder?: (userId: string) => string;
    jobName?: string;
    defaultCron?: string;
    backoffDelayMs?: number;
  }
): Promise<{ upserted: number; removed: number; activeCount: number }> {
  const idBuilder = options?.idBuilder ?? buildSchedulerId;
  const jobName = options?.jobName ?? "hourly-job-discovery";
  const fallbackCron = options?.defaultCron ?? DEFAULT_CRON;
  const backoffDelayMs = options?.backoffDelayMs ?? 60_000;

  const existing = await queue.getJobSchedulers();
  const desiredById = new Map<string, JobSchedulerTarget>();
  for (const target of targets) {
    desiredById.set(idBuilder(target.userId), {
      userId: target.userId,
      cronPattern: target.cronPattern.trim() || fallbackCron,
      timezone: normalizeTimezone(target.timezone, DEFAULT_TIMEZONE),
    });
  }

  let removed = 0;
  for (const item of existing) {
    const id = item.id ?? "";
    if (!id) continue;
    if (!desiredById.has(id)) {
      await queue.removeJobScheduler(id);
      removed += 1;
    }
  }

  let upserted = 0;
  for (const [schedulerId, target] of desiredById.entries()) {
    await queue.upsertJobScheduler(
      schedulerId,
      { pattern: target.cronPattern, tz: target.timezone },
      {
        name: jobName,
        data: { userId: target.userId, triggerType: "SCHEDULED" },
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: backoffDelayMs },
          removeOnComplete: 50,
          removeOnFail: 100,
        },
      }
    );
    upserted += 1;
  }

  const after = await queue.getJobSchedulers();
  return { upserted, removed, activeCount: after.length };
}

async function canReachRedis(url: string): Promise<boolean> {
  const isTls = url.trim().toLowerCase().startsWith("rediss://");
  const probe = new IORedis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    retryStrategy: () => null,
    ...(isTls ? { tls: {} } : {}),
  });

  probe.on("error", () => {
    // Suppress unhandled socket error events when Redis is offline
  });

  try {
    await probe.connect();
    const pong = await probe.ping();
    return pong === "PONG";
  } catch {
    return false;
  } finally {
    probe.disconnect();
  }
}

export async function syncAllEnabledUserSchedules(): Promise<{
  upserted: number;
  removed: number;
  activeCount: number;
}> {
  if (!discoveryQueue) {
    return { upserted: 0, removed: 0, activeCount: 0 };
  }

  const enabledUsers = await prisma.automationSetting.findMany({
    where: { autoDiscoverJobs: true },
    select: { userId: true, timezone: true },
  });

  const targets: JobSchedulerTarget[] = enabledUsers.map((row) => ({
    userId: row.userId,
    cronPattern: DEFAULT_CRON,
    timezone: normalizeTimezone(row.timezone, DEFAULT_TIMEZONE),
  }));

  return reconcileBullMqSchedulers(
    discoveryQueue as unknown as SchedulerQueueAdapter,
    targets
  );
}

export async function syncAllEnabledGmailSchedules(): Promise<{
  upserted: number;
  removed: number;
  activeCount: number;
}> {
  if (!gmailSyncQueue) {
    return { upserted: 0, removed: 0, activeCount: 0 };
  }

  const connections = await prisma.gmailConnection.findMany({
    select: {
      userId: true,
      user: {
        select: {
          automationSettings: { select: { timezone: true } },
        },
      },
    },
  });

  const targets: JobSchedulerTarget[] = connections.map((row) => ({
    userId: row.userId,
    cronPattern: DEFAULT_GMAIL_CRON,
    timezone: normalizeTimezone(
      row.user?.automationSettings?.timezone,
      DEFAULT_TIMEZONE
    ),
  }));

  return reconcileBullMqSchedulers(
    gmailSyncQueue as unknown as SchedulerQueueAdapter,
    targets,
    {
      idBuilder: buildGmailSchedulerId,
      jobName: "periodic-gmail-sync",
      defaultCron: DEFAULT_GMAIL_CRON,
      backoffDelayMs: 30_000,
    }
  );
}

export async function initializeDiscoveryScheduler(options?: {
  startWorker?: boolean;
}): Promise<SchedulerStatus> {
  const startWorker = options?.startWorker ?? true;
  const redisUrl = env.REDIS_URL?.trim();

  if (!redisUrl) {
    return {
      available: false,
      status: "unavailable",
      workerStatus: "unavailable",
      queueName: QUEUE_NAME,
      gmailQueueName: GMAIL_QUEUE_NAME,
      cron: DEFAULT_CRON,
      gmailSyncCron: DEFAULT_GMAIL_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: 0,
      activeGmailSchedulersCount: 0,
      failedJobsCount: 0,
      nextRunAt: getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
      reason:
        "REDIS_URL is not configured in backend/.env. Configure Redis (or Upstash rediss:// URL) to activate BullMQ workers.",
    };
  }

  if (
    discoveryQueue &&
    gmailSyncQueue &&
    redisClient?.status === "ready" &&
    (!startWorker || (discoveryWorker && gmailSyncWorker))
  ) {
    const [schedulers, gmailSchedulers, counts, gmailCounts] = await Promise.all([
      discoveryQueue.getJobSchedulers(),
      gmailSyncQueue.getJobSchedulers(),
      discoveryQueue.getJobCounts("failed"),
      gmailSyncQueue.getJobCounts("failed"),
    ]);
    const nextMillis = schedulers
      .map((s) => s.next)
      .filter((n): n is number => typeof n === "number" && n > 0)
      .sort((a, b) => a - b)[0];

    return {
      available: true,
      status: "connected",
      workerStatus: discoveryWorker ? "running" : "idle",
      queueName: QUEUE_NAME,
      gmailQueueName: GMAIL_QUEUE_NAME,
      cron: DEFAULT_CRON,
      gmailSyncCron: DEFAULT_GMAIL_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: schedulers.length,
      activeGmailSchedulersCount: gmailSchedulers.length,
      failedJobsCount: (counts.failed ?? 0) + (gmailCounts.failed ?? 0),
      nextRunAt: nextMillis
        ? new Date(nextMillis)
        : getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
    };
  }

  const reachable = await canReachRedis(redisUrl);
  if (!reachable) {
    return {
      available: false,
      status: "unavailable",
      workerStatus: "unavailable",
      queueName: QUEUE_NAME,
      gmailQueueName: GMAIL_QUEUE_NAME,
      cron: DEFAULT_CRON,
      gmailSyncCron: DEFAULT_GMAIL_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: 0,
      activeGmailSchedulersCount: 0,
      failedJobsCount: 0,
      nextRunAt: getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
      reason:
        "Redis server is unreachable. Start local Redis or configure your Upstash REDIS_URL.",
    };
  }

  if (!redisClient) {
    redisClient = new IORedis(redisUrl, buildRedisOptions(redisUrl));
    redisClient.on("error", (err) => {
      console.error("[Redis] connection error:", err.message);
    });
  }

  if (!discoveryQueue) {
    discoveryQueue = new Queue<DiscoveryJobPayload>(QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!gmailSyncQueue) {
    gmailSyncQueue = new Queue<DiscoveryJobPayload>(GMAIL_QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!matchingQueue) {
    matchingQueue = new Queue<DiscoveryJobPayload>(MATCHING_QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!autoApplyQueue) {
    autoApplyQueue = new Queue<AutoApplyJobPayload>(AUTO_APPLY_QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!trackingQueue) {
    trackingQueue = new Queue<TrackingJobPayload>(TRACKING_QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!expirationQueue) {
    expirationQueue = new Queue<TrackingJobPayload>(EXPIRATION_QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (!recommendationQueue) {
    recommendationQueue = new Queue<TrackingJobPayload>(
      RECOMMENDATION_QUEUE_NAME,
      { connection: redisClient }
    );
  }

  if (!agentQueue) {
    agentQueue = new Queue<{
      userId: string;
      message: string;
      conversationId?: string;
    }>(AGENT_QUEUE_NAME, { connection: redisClient });
  }

  if (startWorker && !discoveryWorker) {
    discoveryWorker = new Worker<DiscoveryJobPayload>(
      QUEUE_NAME,
      async (job: BullJob<DiscoveryJobPayload>) => {
        const lockKey = `discovery-lock:${job.data.userId}`;
        if (redisClient) {
          const acquired = await redisClient.set(
            lockKey,
            "1",
            "PX",
            110_000,
            "NX"
          );
          if (!acquired) {
            return;
          }
        }
        try {
          await executeHourlyAutomationCycle(
            job.data.userId,
            job.data.triggerType
          );
        } finally {
          if (redisClient) {
            await redisClient.del(lockKey).catch(() => undefined);
          }
        }
        const minuteBucket = Math.floor(Date.now() / 60_000);
        await Promise.allSettled([
          trackingQueue?.add(
            "track-stale-applications",
            { userId: job.data.userId },
            {
              jobId: `track-${job.data.userId}-${minuteBucket}`,
              removeOnComplete: 50,
              removeOnFail: 100,
            }
          ),
          expirationQueue?.add(
            "expire-old-jobs",
            { userId: job.data.userId },
            {
              jobId: `expire-${job.data.userId}-${minuteBucket}`,
              removeOnComplete: 50,
              removeOnFail: 100,
            }
          ),
          recommendationQueue?.add(
            "refresh-recommendations",
            { userId: job.data.userId },
            {
              jobId: `rec-${job.data.userId}-${minuteBucket}`,
              attempts: 2,
              backoff: { type: "exponential", delay: 10_000 },
              removeOnComplete: 50,
              removeOnFail: 100,
            }
          ),
        ]);
      },
      {
        connection: redisClient.duplicate(),
        concurrency: 1,
      }
    );

    discoveryWorker.on("failed", (job, err) => {
      const userId = job?.data?.userId;
      console.error(`[Worker:${QUEUE_NAME}] job ${job?.id} failed:`, err.message);
      if (!userId) return;
      void prisma.applicationLog
        .create({
          data: {
            userId,
            category: "SYSTEM",
            title: "Hourly discovery worker task failed",
            description:
              err instanceof Error ? err.message.slice(0, 400) : String(err),
            status: "ATTENTION",
          },
        })
        .catch(() => undefined);
    });
  }

  if (startWorker && !gmailSyncWorker) {
    gmailSyncWorker = new Worker<DiscoveryJobPayload>(
      GMAIL_QUEUE_NAME,
      async (job: BullJob<DiscoveryJobPayload>) => {
        await syncGmailMessages(job.data.userId, 50, "ALL_MAIL");
      },
      {
        connection: redisClient.duplicate(),
        concurrency: 2,
      }
    );

    gmailSyncWorker.on("failed", (job, err) => {
      const userId = job?.data?.userId;
      console.error(
        `[Worker:${GMAIL_QUEUE_NAME}] job ${job?.id} failed:`,
        err.message
      );
      if (!userId) return;
      void prisma.applicationLog
        .create({
          data: {
            userId,
            category: "SYSTEM",
            title: "Periodic Gmail sync task failed",
            description:
              err instanceof Error ? err.message.slice(0, 400) : String(err),
            status: "ATTENTION",
          },
        })
        .catch(() => undefined);
    });
  }

  if (startWorker && !matchingWorker) {
    matchingWorker = new Worker<DiscoveryJobPayload>(
      MATCHING_QUEUE_NAME,
      async (job: BullJob<DiscoveryJobPayload>) => {
        const matches = await prisma.jobMatch.findMany({
          where: { userId: job.data.userId, matchScore: { gte: 75 } },
          include: { job: true },
          orderBy: { matchScore: "desc" },
          take: 25,
        });
        for (const m of matches) {
          if (autoApplyQueue) {
            await autoApplyQueue.add(
              "auto-apply-job",
              {
                userId: job.data.userId,
                jobId: m.jobId,
                matchScore: m.matchScore,
                matchedSkills: m.matchedSkills,
                missingSkills: m.missingSkills,
              },
              {
                jobId: `auto-apply-${job.data.userId}-${m.jobId}`,
                attempts: 3,
                backoff: { type: "exponential", delay: 30_000 },
                removeOnComplete: 50,
                removeOnFail: 100,
              }
            );
          }
        }
      },
      { connection: redisClient.duplicate(), concurrency: 1 }
    );
  }

  if (startWorker && !autoApplyWorker) {
    autoApplyWorker = new Worker<AutoApplyJobPayload>(
      AUTO_APPLY_QUEUE_NAME,
      async (job: BullJob<AutoApplyJobPayload>) => {
        await executeAutoApplyForJob(job.data);
      },
      {
        connection: redisClient.duplicate(),
        concurrency: 1,
        limiter: { max: 5, duration: 60_000 },
      }
    );
  }

  if (startWorker && !trackingWorker) {
    trackingWorker = new Worker<TrackingJobPayload>(
      TRACKING_QUEUE_NAME,
      async (job: BullJob<TrackingJobPayload>) => {
        const staleCutoff = new Date(Date.now() - 15 * 60_000);
        await prisma.application.updateMany({
          where: {
            userId: job.data.userId,
            status: "APPLYING",
            updatedAt: { lt: staleCutoff },
          },
          data: {
            status: "NEEDS_ATTENTION",
            failureReason: "Auto-apply worker timed out; marked Needs Attention.",
          },
        });
      },
      { connection: redisClient.duplicate(), concurrency: 1 }
    );
  }

  if (startWorker && !expirationWorker) {
    expirationWorker = new Worker<TrackingJobPayload>(
      EXPIRATION_QUEUE_NAME,
      async (job: BullJob<TrackingJobPayload>) => {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        await prisma.job.updateMany({
          where: {
            userId: job.data.userId,
            isExpired: false,
            postedAt: { lt: thirtyDaysAgo },
          },
          data: { isExpired: true },
        });
      },
      { connection: redisClient.duplicate(), concurrency: 1 }
    );
  }

  if (startWorker && !recommendationWorker) {
    recommendationWorker = new Worker<TrackingJobPayload>(
      RECOMMENDATION_QUEUE_NAME,
      async (job: BullJob<TrackingJobPayload>) => {
        await generateRecommendationsForUser(job.data.userId);
      },
      { connection: redisClient.duplicate(), concurrency: 2 }
    );
  }

  if (startWorker && !agentWorker) {
    agentWorker = new Worker<{
      userId: string;
      message: string;
      conversationId?: string;
    }>(
      AGENT_QUEUE_NAME,
      async (job) => {
        await runAgentChat({
          userId: job.data.userId,
          message: job.data.message,
          conversationId: job.data.conversationId,
        });
      },
      { connection: redisClient.duplicate(), concurrency: 2 }
    );
  }

  const [syncedDiscovery, syncedGmail] = await Promise.all([
    syncAllEnabledUserSchedules(),
    syncAllEnabledGmailSchedules(),
  ]);
  const [schedulers, counts, gmailCounts] = await Promise.all([
    discoveryQueue.getJobSchedulers(),
    discoveryQueue.getJobCounts("failed"),
    gmailSyncQueue.getJobCounts("failed"),
  ]);
  const nextMillis = schedulers
    .map((s) => s.next)
    .filter((n): n is number => typeof n === "number" && n > 0)
    .sort((a, b) => a - b)[0];

  return {
    available: true,
    status: "connected",
    workerStatus: discoveryWorker ? "running" : "idle",
    queueName: QUEUE_NAME,
    gmailQueueName: GMAIL_QUEUE_NAME,
    cron: DEFAULT_CRON,
    gmailSyncCron: DEFAULT_GMAIL_CRON,
    timezone: DEFAULT_TIMEZONE,
    frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
    activeSchedulersCount: syncedDiscovery.activeCount,
    activeGmailSchedulersCount: syncedGmail.activeCount,
    failedJobsCount: (counts.failed ?? 0) + (gmailCounts.failed ?? 0),
    nextRunAt: nextMillis
      ? new Date(nextMillis)
      : getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
  };
}

export async function getSchedulerStatus(
  userTimezone?: string
): Promise<SchedulerStatus> {
  const status = await initializeDiscoveryScheduler({
    startWorker: env.SEPARATE_WORKER !== "true",
  });
  const tz = normalizeTimezone(userTimezone, status.timezone);
  return {
    ...status,
    timezone: tz,
    nextRunAt: status.available
      ? status.nextRunAt
      : getNextCronDate(status.cron, tz),
  };
}

export async function scheduleUserDiscovery(
  userId: string,
  enabled: boolean,
  cronPattern = DEFAULT_CRON,
  timezone?: string
): Promise<SchedulerStatus> {
  const userSetting = await prisma.automationSetting.findUnique({
    where: { userId },
    select: { timezone: true },
  });
  const resolvedTz = normalizeTimezone(
    timezone ?? userSetting?.timezone,
    DEFAULT_TIMEZONE
  );

  const status = await initializeDiscoveryScheduler({
    startWorker: env.SEPARATE_WORKER !== "true",
  });
  if (!status.available || !discoveryQueue) {
    return {
      ...status,
      cron: cronPattern,
      timezone: resolvedTz,
      frequencyLabel: formatCronFrequencyLabel(cronPattern),
      nextRunAt: getNextCronDate(cronPattern, resolvedTz),
    };
  }

  await prisma.automationSetting.upsert({
    where: { userId },
    update: {
      autoDiscoverJobs: enabled,
      timezone: resolvedTz,
    },
    create: {
      userId,
      autoDiscoverJobs: enabled,
      timezone: resolvedTz,
    },
  });

  const schedulerId = buildSchedulerId(userId);
  if (enabled) {
    await discoveryQueue.upsertJobScheduler(
      schedulerId,
      { pattern: cronPattern, tz: resolvedTz },
      {
        name: "hourly-job-discovery",
        data: { userId, triggerType: "SCHEDULED" },
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: 60_000 },
          removeOnComplete: 50,
          removeOnFail: 100,
        },
      }
    );
  } else {
    await discoveryQueue.removeJobScheduler(schedulerId);
  }

  const [schedulers, counts] = await Promise.all([
    discoveryQueue.getJobSchedulers(),
    discoveryQueue.getJobCounts("failed"),
  ]);
  const userSched = schedulers.find((s) => s.id === schedulerId);

  return {
    ...status,
    cron: cronPattern,
    timezone: resolvedTz,
    frequencyLabel: formatCronFrequencyLabel(cronPattern),
    activeSchedulersCount: schedulers.length,
    failedJobsCount: counts.failed ?? 0,
    nextRunAt: userSched?.next
      ? new Date(userSched.next)
      : getNextCronDate(cronPattern, resolvedTz),
  };
}

export async function scheduleUserGmailSync(
  userId: string,
  enabled: boolean
): Promise<void> {
  const status = await initializeDiscoveryScheduler({
    startWorker: env.SEPARATE_WORKER !== "true",
  });
  if (!status.available || !gmailSyncQueue) return;

  const schedulerId = buildGmailSchedulerId(userId);
  if (enabled) {
    const userSetting = await prisma.automationSetting.findUnique({
      where: { userId },
      select: { timezone: true },
    });
    const tz = normalizeTimezone(userSetting?.timezone, DEFAULT_TIMEZONE);
    await gmailSyncQueue.upsertJobScheduler(
      schedulerId,
      { pattern: DEFAULT_GMAIL_CRON, tz },
      {
        name: "periodic-gmail-sync",
        data: { userId, triggerType: "SCHEDULED" },
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: 30_000 },
          removeOnComplete: 50,
          removeOnFail: 100,
        },
      }
    );
  } else {
    await gmailSyncQueue.removeJobScheduler(schedulerId);
  }
}

export async function triggerStartupSyncForEnabledUsers(): Promise<number> {
  if (!discoveryQueue) return 0;

  const enabledUsers = await prisma.automationSetting.findMany({
    where: { autoDiscoverJobs: true },
    select: { userId: true },
  });

  const minuteBucket = Math.floor(Date.now() / 60_000);
  let enqueued = 0;

  for (const row of enabledUsers) {
    await discoveryQueue.add(
      "startup-job-sync",
      { userId: row.userId, triggerType: "SCHEDULED" },
      {
        jobId: `startup-sync-${row.userId}-${minuteBucket}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 60_000 },
        removeOnComplete: 50,
        removeOnFail: 100,
      }
    );
    enqueued += 1;
  }

  return enqueued;
}

export async function closeDiscoveryQueue(): Promise<void> {
  await Promise.allSettled([
    discoveryWorker?.close(),
    matchingWorker?.close(),
    autoApplyWorker?.close(),
    trackingWorker?.close(),
    expirationWorker?.close(),
    recommendationWorker?.close(),
    agentWorker?.close(),
    gmailSyncWorker?.close(),
    discoveryQueue?.close(),
    matchingQueue?.close(),
    autoApplyQueue?.close(),
    trackingQueue?.close(),
    expirationQueue?.close(),
    recommendationQueue?.close(),
    agentQueue?.close(),
    gmailSyncQueue?.close(),
    redisClient?.quit(),
  ]);
  discoveryWorker = null;
  matchingWorker = null;
  autoApplyWorker = null;
  trackingWorker = null;
  expirationWorker = null;
  recommendationWorker = null;
  agentWorker = null;
  gmailSyncWorker = null;
  discoveryQueue = null;
  matchingQueue = null;
  autoApplyQueue = null;
  trackingQueue = null;
  expirationQueue = null;
  recommendationQueue = null;
  agentQueue = null;
  gmailSyncQueue = null;
  redisClient = null;
}
