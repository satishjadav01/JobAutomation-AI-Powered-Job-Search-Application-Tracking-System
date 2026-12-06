import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import {
  closeDiscoveryQueue,
  initializeDiscoveryScheduler,
} from "./queues/job-discovery.queue";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `JobPilot AI backend listening on http://127.0.0.1:${env.PORT} (${env.NODE_ENV})`
  );
  void initializeDiscoveryScheduler({
    startWorker: env.SEPARATE_WORKER !== "true",
  }).then((scheduler) => {
    if (scheduler.available) {
      console.log(
        `BullMQ connected: queues [${scheduler.queueName}, ${scheduler.gmailQueueName}], discovery=${scheduler.activeSchedulersCount}, gmail=${scheduler.activeGmailSchedulersCount}, worker=${scheduler.workerStatus}`
      );
    } else {
      console.log(`BullMQ scheduler unavailable: ${scheduler.reason}`);
    }
  });
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await closeDiscoveryQueue();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled Promise Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught Exception:", err);
  void shutdown("uncaughtException");
});

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
