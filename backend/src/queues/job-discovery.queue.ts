import { Queue, Worker, type Job as BullJob } from "bullmq";
import IORedis from "ioredis";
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
import { syncGmailMessages } from "../services/gmail/gmail.service";

export interface SchedulerStatus {
  available: boolean;
  status: "connected" | "unavailable";
  workerStatus: "running" | "idle" | "unavailable";
  queueName: string;
  cron: string;
  timezone: string;
  frequencyLabel: string;
  activeSchedulersCount: number;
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
const DEFAULT_CRON = env.DISCOVERY_CRON || "0 * * * *";
const DEFAULT_TIMEZONE = normalizeTimezone(env.APP_TIMEZONE, "Asia/Kolkata");

let redisClient: IORedis | null = null;
let discoveryQueue: Queue<DiscoveryJobPayload> | null = null;
let discoveryWorker: Worker<DiscoveryJobPayload> | null = null;

export function buildSchedulerId(userId: string): string {
  return `user-discovery-${userId}`;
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
 * never accumulate duplicate recurring jobs or retain stale 6-hour schedules.
 */
export async function reconcileBullMqSchedulers(
  queue: SchedulerQueueAdapter,
  targets: JobSchedulerTarget[]
): Promise<{ upserted: number; removed: number; activeCount: number }> {
  const existing = await queue.getJobSchedulers();
  const desiredById = new Map<string, JobSchedulerTarget>();
  for (const target of targets) {
    desiredById.set(buildSchedulerId(target.userId), {
      userId: target.userId,
      cronPattern: target.cronPattern.trim() || DEFAULT_CRON,
      timezone: normalizeTimezone(target.timezone, DEFAULT_TIMEZONE),
    });
  }

  let removed = 0;
  for (const item of existing) {
    const id = item.id ?? "";
    if (!id) continue;
    const desired = desiredById.get(id);
    if (!desired) {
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
        name: "hourly-job-discovery",
        data: { userId: target.userId, triggerType: "SCHEDULED" },
        opts: {
          attempts: 3,
          backoff: { type: "exponential", delay: 60_000 },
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
  const probe = new IORedis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    connectTimeout: 1500,
    retryStrategy: () => null,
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
      cron: DEFAULT_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: 0,
      failedJobsCount: 0,
      nextRunAt: getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
      reason:
        "REDIS_URL is not configured in backend/.env. Configure Redis to activate BullMQ hourly job discovery.",
    };
  }

  if (
    discoveryQueue &&
    redisClient?.status === "ready" &&
    (!startWorker || discoveryWorker)
  ) {
    const [schedulers, counts] = await Promise.all([
      discoveryQueue.getJobSchedulers(),
      discoveryQueue.getJobCounts("failed", "active", "waiting"),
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
      cron: DEFAULT_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: schedulers.length,
      failedJobsCount: counts.failed ?? 0,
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
      cron: DEFAULT_CRON,
      timezone: DEFAULT_TIMEZONE,
      frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
      activeSchedulersCount: 0,
      failedJobsCount: 0,
      nextRunAt: getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
      reason: `Redis server is unreachable at ${redisUrl}. Start Redis to enable BullMQ hourly job discovery.`,
    };
  }

  if (!redisClient) {
    redisClient = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
    });
    redisClient.on("error", () => {
      // Handled gracefully via status checks
    });
  }

  if (!discoveryQueue) {
    discoveryQueue = new Queue<DiscoveryJobPayload>(QUEUE_NAME, {
      connection: redisClient,
    });
  }

  if (startWorker && !discoveryWorker) {
    discoveryWorker = new Worker<DiscoveryJobPayload>(
      QUEUE_NAME,
      async (job: BullJob<DiscoveryJobPayload>) => {
        await executeHourlyAutomationCycle(
          job.data.userId,
          job.data.triggerType
        );
      },
      {
        connection: redisClient.duplicate(),
        concurrency: 1,
      }
    );

    discoveryWorker.on("failed", (job, err) => {
      const userId = job?.data?.userId;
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

  const synced = await syncAllEnabledUserSchedules();
  const [schedulers, counts] = await Promise.all([
    discoveryQueue.getJobSchedulers(),
    discoveryQueue.getJobCounts("failed"),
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
    cron: DEFAULT_CRON,
    timezone: DEFAULT_TIMEZONE,
    frequencyLabel: formatCronFrequencyLabel(DEFAULT_CRON),
    activeSchedulersCount: synced.activeCount,
    failedJobsCount: counts.failed ?? 0,
    nextRunAt: nextMillis
      ? new Date(nextMillis)
      : getNextCronDate(DEFAULT_CRON, DEFAULT_TIMEZONE),
  };
}

export async function getSchedulerStatus(
  userTimezone?: string
): Promise<SchedulerStatus> {
  const status = await initializeDiscoveryScheduler({
    startWorker: process.env.SEPARATE_WORKER !== "true",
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
    startWorker: process.env.SEPARATE_WORKER !== "true",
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

export async function closeDiscoveryQueue(): Promise<void> {
  await Promise.allSettled([
    discoveryWorker?.close(),
    discoveryQueue?.close(),
    redisClient?.quit(),
  ]);
  discoveryWorker = null;
  discoveryQueue = null;
  redisClient = null;
}
