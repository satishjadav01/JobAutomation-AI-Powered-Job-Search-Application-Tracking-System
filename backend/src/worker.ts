import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import {
  closeDiscoveryQueue,
  initializeDiscoveryScheduler,
} from "./queues/job-discovery.queue";

async function startWorker() {
  console.log(
    `Starting JobPilot AI standalone hourly discovery worker (cron: "${env.DISCOVERY_CRON}", timezone: "${env.APP_TIMEZONE}")...`
  );

  const status = await initializeDiscoveryScheduler({ startWorker: true });
  if (status.available) {
    console.log(
      `Worker running on queue "${status.queueName}" (${status.activeSchedulersCount} active hourly scheduler(s), next run: ${status.nextRunAt?.toISOString() ?? "n/a"}).`
    );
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

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void startWorker();
