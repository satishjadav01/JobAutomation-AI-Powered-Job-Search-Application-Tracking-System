import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import {
  closeDiscoveryQueue,
  initializeDiscoveryScheduler,
  triggerStartupSyncForEnabledUsers,
} from "./queues/job-discovery.queue";

async function startWorker() {
  console.log(
    `Starting JobPilot AI standalone worker (discovery="${env.DISCOVERY_CRON}", gmailSync="${env.GMAIL_SYNC_CRON}", timezone="${env.APP_TIMEZONE}")...`
  );

  const status = await initializeDiscoveryScheduler({ startWorker: true });
  if (status.available) {
    console.log(
      `Workers running on queues [${status.queueName}, ${status.gmailQueueName}] (${status.activeSchedulersCount} 30-min discovery, ${status.activeGmailSchedulersCount} 5-min Gmail sync, next discovery: ${status.nextRunAt?.toISOString() ?? "n/a"}).`
    );
    const startupCount = await triggerStartupSyncForEnabledUsers();
    if (startupCount > 0) {
      console.log(`Enqueued immediate startup job sync for ${startupCount} user(s).`);
    }
  } else {
    console.warn(`Worker unable to connect to Redis: ${status.reason}`);
    process.exitCode = 1;
    await prisma.$disconnect();
    return;
  }

  const shutdown = async (signal: string) => {
    console.log(`Worker received ${signal}, shutting down gracefully...`);
    await closeDiscoveryQueue();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("unhandledRejection", (reason) => {
    console.error("[Worker] Unhandled Promise Rejection:", reason);
  });

  process.on("uncaughtException", (err) => {
    console.error("[Worker] Uncaught Exception:", err);
    void shutdown("uncaughtException");
  });

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void startWorker();
