import { Queue, Worker, type Job as BullJob } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env";
import { runJobDiscoveryForUser } from "../services/discovery/discovery.service";

export interface SchedulerStatus {
  available: boolean;
  status: "connected" | "unavailable";
  queueName: string;
  cron: string;
  reason?: string;
}

interface DiscoveryJobPayload {
  userId: string;
  triggerType: "MANUAL" | "SCHEDULED";
}

const QUEUE_NAME = "job-discovery";

let redisClient: IORedis | null = null;
let discoveryQueue: Queue<DiscoveryJobPayload> | null = null;
let discoveryWorker: Worker<DiscoveryJobPayload> | null = null;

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

export async function initializeDiscoveryScheduler(): Promise<SchedulerStatus> {
  const redisUrl = env.REDIS_URL?.trim();
  if (!redisUrl) {
    return {
      available: false,
      status: "unavailable",
      queueName: QUEUE_NAME,
      cron: env.DISCOVERY_CRON,
      reason:
        "REDIS_URL is not configured in backend/.env. Configure Redis to activate BullMQ scheduled job searches.",
    };
  }

  if (discoveryQueue && discoveryWorker && redisClient?.status === "ready") {
    return {
      available: true,
      status: "connected",
      queueName: QUEUE_NAME,
      cron: env.DISCOVERY_CRON,
    };
  }

  const reachable = await canReachRedis(redisUrl);
  if (!reachable) {
    return {
      available: false,
      status: "unavailable",
      queueName: QUEUE_NAME,
      cron: env.DISCOVERY_CRON,
      reason: `Redis server is unreachable at ${redisUrl}. Start Redis to enable BullMQ scheduled searches.`,
    };
  }

  redisClient = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
  });
  redisClient.on("error", () => {
    // Handled gracefully via status checks
  });

  discoveryQueue = new Queue<DiscoveryJobPayload>(QUEUE_NAME, {
    connection: redisClient,
  });

  discoveryWorker = new Worker<DiscoveryJobPayload>(
    QUEUE_NAME,
    async (job: BullJob<DiscoveryJobPayload>) => {
      await runJobDiscoveryForUser(job.data.userId, {
        triggerType: job.data.triggerType,
      });
    },
    { connection: redisClient.duplicate() }
  );

  return {
    available: true,
    status: "connected",
    queueName: QUEUE_NAME,
    cron: env.DISCOVERY_CRON,
  };
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  return initializeDiscoveryScheduler();
}

export async function scheduleUserDiscovery(
  userId: string,
  enabled: boolean,
  cronPattern = env.DISCOVERY_CRON
): Promise<SchedulerStatus> {
  const status = await initializeDiscoveryScheduler();
  if (!status.available || !discoveryQueue) {
    return status;
  }

  const schedulerId = `user-discovery-${userId}`;
  if (enabled) {
    await discoveryQueue.upsertJobScheduler(
      schedulerId,
      { pattern: cronPattern },
      {
        name: "scheduled-job-discovery",
        data: { userId, triggerType: "SCHEDULED" },
      }
    );
  } else {
    await discoveryQueue.removeJobScheduler(schedulerId);
  }

  return {
    ...status,
    cron: cronPattern,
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
