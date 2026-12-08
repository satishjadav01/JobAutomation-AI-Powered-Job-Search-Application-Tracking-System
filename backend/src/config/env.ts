import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_SECRET: z
    .string()
    .min(16, "JWT_SECRET must be at least 16 characters long"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  COOKIE_NAME: z.string().default("jobpilot_token"),
  REDIS_URL: z.string().optional(),
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),
  RAPIDAPI_KEY: z.string().optional(),
  USAJOBS_API_KEY: z.string().optional(),
  USAJOBS_USER_AGENT: z.string().optional(),
  JOOBLE_API_KEY: z.string().optional(),
  THEMUSE_API_KEY: z.string().optional(),
  TAVILY_API_KEY: z.string().optional(),
  BRAVE_SEARCH_API_KEY: z.string().optional(),
  DISCOVERY_CRON: z.string().default("*/2 * * * *"),
  GMAIL_SYNC_CRON: z.string().default("*/5 * * * *"),
  APP_TIMEZONE: z.string().default("Asia/Kolkata"),
  SEPARATE_WORKER: z.enum(["true", "false"]).optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z
    .string()
    .default("http://127.0.0.1:4000/api/emails/oauth/callback"),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  GMAIL_API_BASE: z.string().default("https://gmail.googleapis.com/gmail/v1"),
  GOOGLE_OAUTH_TOKEN_URL: z
    .string()
    .default("https://oauth2.googleapis.com/token"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "Invalid backend environment variables:",
    parsed.error.flatten().fieldErrors
  );
  throw new Error("Failed to validate backend environment variables.");
}

export const env = parsed.data;
