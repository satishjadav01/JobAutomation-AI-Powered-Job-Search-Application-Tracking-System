import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import {
  closeDiscoveryQueue,
  initializeDiscoveryScheduler,
} from "./queues/job-discovery.queue";
import { hashPassword } from "./lib/password";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `JobPilot AI backend listening on http://127.0.0.1:${env.PORT} (${env.NODE_ENV})`,
  );
  void initializeDiscoveryScheduler({
    startWorker: env.SEPARATE_WORKER !== "true",
  }).then((scheduler) => {
    if (scheduler.available) {
      console.log(
        `BullMQ connected: queues [${scheduler.queueName}, ${scheduler.gmailQueueName}], discovery=${scheduler.activeSchedulersCount}, gmail=${scheduler.activeGmailSchedulersCount}, worker=${scheduler.workerStatus}`,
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

async function ensureDemoAccount() {
  const email = "alex@jobpilot.ai";
  const passwordHash = await hashPassword("DemoPass123!");
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { passwordHash },
    });
  } else {
    await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: "Alex Morgan",
        profile: {
          create: {
            headline: "Job Seeker",
            preferredWorkMode: "REMOTE",
          },
        },
        automationSettings: { create: {} },
      },
    });
  }

  console.log(`Demo account ready: ${email}`);
}

void ensureDemoAccount().catch((err) => {
  console.error("Failed to ensure demo account:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled Promise Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught Exception:", err);
  void shutdown("uncaughtException");
});

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
