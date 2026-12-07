import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { applicationsRouter } from "./routes/applications.routes";
import { analyticsRouter } from "./routes/analytics.routes";
import { authRouter } from "./routes/auth.routes";
import { automationRouter } from "./routes/automation.routes";
import { dashboardRouter } from "./routes/dashboard.routes";
import { emailsRouter } from "./routes/emails.routes";
import { healthRouter } from "./routes/health.routes";
import { jobSourcesRouter } from "./routes/job-sources.routes";
import { jobSyncRouter } from "./routes/job-sync.routes";
import { jobsRouter } from "./routes/jobs.routes";
import { notificationsRouter } from "./routes/notifications.routes";
import { profileRouter } from "./routes/profile.routes";
import { recommendationsRouter } from "./routes/recommendations.routes";
import { resumesRouter } from "./routes/resumes.routes";
import { agentRouter } from "./agents/orchestrator/agent.routes";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((origin) => origin.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/resumes", resumesRouter);
  app.use("/api/jobs", jobsRouter);
  app.use("/api/recommendations", recommendationsRouter);
  app.use("/api/agent", agentRouter);
  app.use("/api/job-sync", jobSyncRouter);
  app.use("/api/job-sources", jobSourcesRouter);
  app.use("/api/automation", automationRouter);
  app.use("/api/applications", applicationsRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/emails", emailsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
