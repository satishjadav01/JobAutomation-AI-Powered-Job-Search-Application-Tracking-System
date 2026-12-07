# JobPilot AI — System Architecture & Reference (`SYSTEM.md`)

**Live Frontend (Vercel):** https://job-automation-ai-powered-job-searc.vercel.app  
**Live Backend API (Render):** https://jobautomation-ai-powered-job-search-v5uf.onrender.com  
**Repository:** https://github.com/satishjadav01/JobAutomation-AI-Powered-Job-Search-Application-Tracking-System.git

---

## 1. High-Level Architecture

JobPilot AI is a full-stack autonomous job discovery, matching, application, AI agent orchestration, and recruiter-email tracking platform:

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, shadcn/ui (Radix UI), Framer Motion, Recharts, Lucide React, Next Themes — deployed on **Vercel**.
- **Backend API:** Node.js, Express 5, TypeScript, Prisma ORM, Zod, JWT + bcryptjs — deployed on **Render** (`jobpilot-ai-backend`).
- **Background Worker:** Always-on BullMQ worker (`npm --prefix backend run worker`) — deployed on **Render** (`jobpilot-ai-worker`).
- **Database:** PostgreSQL (managed **Neon** in production).
- **Queue / Cache:** Redis (managed **Upstash** `rediss://...` in production).
- **API Proxy:** Next.js route handler `src/app/api/[...path]/route.ts` forwards `/api/*` requests to `BACKEND_URL`, attaching both `credentials: "include"` cookies and `Authorization: Bearer <token>` from `src/lib/api-client.ts` (with a 15s GET cache and in-flight deduplication).

---

## 2. Core Modules

### Module 01 — Global Job Discovery & 30-Min Sync (`*/30 * * * *`)
- **Sources (`backend/src/services/discovery/sources.ts`):**
  - Greenhouse Job Board API (`razorpaysoftwareprivatelimited` + custom boards)
  - Lever Postings API (`meesho`, `cred`, `fampay` + custom boards)
  - Ashby Public Job Posting API (`linear`)
  - Remotive Public Jobs API & Arbeitnow Public Job Board API
  - Keyed APIs (when configured): Adzuna (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`), JSearch (`RAPIDAPI_KEY`), USAJOBS (`USAJOBS_API_KEY`, `USAJOBS_USER_AGENT`), Jooble (`JOOBLE_API_KEY`)
- **Deduplication & Sync (`backend/src/services/discovery/discovery.service.ts`):**
  - 4-layer duplicate check: `source + externalId`, normalized `sourceUrl`, `title::company`, and SHA-256 `descriptionFingerprint`.
  - Updates existing jobs when descriptions change (`jobsUpdated`) while preserving application history.
  - Per-user concurrency lock (`activeDiscoveryUsers`) prevents overlapping sync runs (`409 SYNC_ALREADY_RUNNING`).
  - Records every run in `DiscoveryRun` and `JobSyncLog`.

### Module 02 — AI Matching & Automatic Application Engine
- **Weighted Matching (`backend/src/services/discovery/matcher.ts`):**
  - Required skills (35%), Experience compatibility (25%), Job title relevance (15%), Location & work mode (10%), Salary compatibility (10%), Preferred skills (5%).
  - Hard experience compatibility check (`experienceCompatible`) and match classification (`Excellent Match`, `Good Match`, `Average Match`, `Low Match`).
- **Auto-Apply (`backend/src/services/applications/portal-submitter.ts`):**
  - When `autoApplyEnabled` is true and a job meets `minMatchScore` (default `75%`, floor `60%`), runs `executeAutoApplyForJob` with per-`(userId, jobId)` and normalized-URL locks.
  - Supports **Greenhouse** API, **Lever** API, **Ashby**, and **Recruiter Email** (via Gmail OAuth/SMTP with resume PDF/DOCX attached).
  - Never fabricates missing answers or bypasses CAPTCHA/MFA/login walls; stops safely as `NEEDS_ATTENTION` and creates a `Notification`.
  - Records `TailoredResume` highlights and `ApplicationLog` audit entries.

### Module 03 & 04 — Gmail Integration, Status Tracking & Email Assistant
- **Transport (`backend/src/services/gmail/gmail.service.ts`, `imap-smtp.ts`):**
  - Supports **Gmail OAuth 2.0** (HTTPS) and **App Password IMAP/SMTP** (IPv4 `resolve4` DNS + port `465` → `587` STARTTLS fallback).
  - Tokens and App Passwords are AES-encrypted at rest (`TOKEN_ENCRYPTION_KEY`).
- **Classification & Interview Extraction (`backend/src/services/gmail/email-classifier.ts`):**
  - Categorizes inbound emails (`APPLICATION_CONFIRMATION`, `INTERVIEW_INVITATION`, `SHORTLISTED`, `ASSESSMENT`, `RECRUITER_FOLLOW_UP`, `ADDITIONAL_INFORMATION`, `REJECTION`, `OFFER_LETTER`, `OTHER`).
  - Automatically updates matched `Application` status, extracts `Interview` details (`interviewDate`, `interviewTime`, `timezone`, `interviewType`, `meetingLink`, `recruiterName`, `recruiterEmail`), and generates editable reply drafts (requiring explicit user approval before sending).

### Module 05 — Analytics & BullMQ Worker Queues
- **Analytics (`backend/src/routes/analytics.routes.ts`, `dashboard.routes.ts`):**
  - Real PostgreSQL aggregations with `today`, `7d`, `30d`, `90d`, `all`, and custom date filters (`/api/analytics/overview`, `/jobs`, `/applications`, `/interviews`, `/resumes`, `/api/dashboard/summary`).
- **BullMQ Queues (`backend/src/queues/job-discovery.queue.ts`, `backend/src/worker.ts`):**
  - `job-discovery` (`*/30 * * * *` + startup sync via `triggerStartupSyncForEnabledUsers()`)
  - `gmail-sync` (`*/5 * * * *`)
  - `job-matching`, `job-recommendation`, `agent-tasks`, `auto-apply` (rate-limited, 3 retries with exponential backoff), `application-tracking` (stale `APPLYING` recovery), and `job-expiration` (30-day job expiration).

### Module 06 — AI Job Recommendation Engine
- **Scoring (`backend/src/services/recommendations/recommendation.service.ts`):** Required skills (30%), Experience (20%), Title relevance (15%), Location & work mode (10%), Salary compatibility (10%), Preferred skills (10%), User activity/preferences (5%).
- **Categories:** `BEST_MATCH`, `EXCELLENT_OPPORTUNITY`, `RECENTLY_DISCOVERED`, `REMOTE_OPPORTUNITY`, `RECOMMENDED_STARTUP`, `HIGH_SALARY`, `SKILLS_BASED`.
- **Smart Controls:** Excludes expired & applied jobs, deduplicates via `@@unique([userId, jobId])`, tracks clicks, saves, dismissals, and conversions; automatically refreshes after job discovery or profile/skill updates.

### Module 07 — Central Autonomous AI Agent (`backend/src/agents/orchestrator/`)
- **Orchestrator & Planning:**
  - `agent-planner.ts`: Natural-language intent planner supporting OpenAI structured JSON planning (`OPENAI_API_KEY`, `OPENAI_MODEL`) with deterministic multi-step fallback routing (including `AUTONOMOUS_FIND_AND_APPLY`, `GLOBAL_JOB_SEARCH`, `MATCH_AND_RECOMMEND`, `COMPANY_INTELLIGENCE`, `RECRUITER_FINDER`, `GMAIL_SYNC_AND_ANALYSIS`, `FOLLOW_UP_REMINDERS`, `ANALYTICS_REPORT`, `SYSTEM_MONITOR`).
  - `agent-executor.ts`: Executes up to `agentMaxSteps` (max `8`) with cooperative cancellation checks and `AgentToolExecution` audit logs.
  - `agent.service.ts`: Runs chat tasks, persists `AgentConversation` / `AgentMessage` / `AgentTask`, and synthesizes natural-language summaries via OpenAI when `OPENAI_API_KEY` is configured.
  - `agent-permissions.ts`: 3-tier authorization guard (`READ`, `CONTROLLED_WRITE`, `EXTERNAL_SIDE_EFFECT`). External actions require `agentAutoExecuteExternal: true` or `confirmExternal: true`.
  - `agent-memory.ts` & `agent-context.ts`: Persistent user-isolated `AgentMemory` (excludes passwords and tokens).
- **Allowlisted Tools (`agent-tools.ts`):**
  - `web_search_jobs`: Uses `TAVILY_API_KEY` or `BRAVE_SEARCH_API_KEY` when configured, and falls back to live public web/job search across **Remotive**, **Arbeitnow**, and **Hacker News** (`provider: live-public-web`) when no key is set.
  - `search_stored_jobs`: Normalizes tech tokens (`react.js -> react`, `node.js -> node`, `next.js -> next`) and searches `title`, `description`, and `company.name`.
  - `discover_jobs`, `match_and_recommend_jobs`, `company_intelligence`, `find_recruiters_and_draft`, `apply_eligible_jobs`, `sync_and_analyze_gmail`, `followup_reminders`, `retry_failed_applications`, `analytics_report`, `system_monitor`, `toggle_automation`.
- **Autonomous Find & Auto-Apply (`/agent`):**
  - **Enable Autonomous** header toggle sets `agentAutoExecuteExternal`, `autoDiscoverJobs`, `autoApplyEnabled` (`true`) and `requireApprovalBeforeApply` (`false`) via `PATCH /api/agent/settings` and reconciles `scheduleUserDiscovery`.
  - **Find & Auto-Apply** button runs `AUTONOMOUS_FIND_AND_APPLY` (`discover_jobs` → `match_and_recommend_jobs` → `apply_eligible_jobs`) with `confirmExternal: true`.
  - Inline **Approve & Execute** banner lets users approve `BLOCKED` external steps directly from chat.

### Module 08 — Modern SaaS UI & Navigation (`src/`)
- **Design System (`src/app/globals.css`, `src/app/layout.tsx`):** Dark-navy and crisp light themes (`next-themes`), Framer Motion toast notifications (`ToastProvider`), loading skeletons (`Skeleton`, `CardSkeleton`, `TableSkeleton`), `ConfirmDialog`, and enhanced `StatCard`.
- **Shell & Navigation (`src/config/navigation.ts`, `src/components/layout/`):**
  - Collapsible desktop sidebar (`w-64` ↔ `w-[72px]` persisted in `localStorage`) with Workspace, Intelligence & AI, and Profile & System groups.
  - Top header with `⌘K` global search, quick `AI Agent` CTA, `ThemeToggle`, `NotificationsMenu`, and `ProfileMenu`.
- **Dashboard (`src/components/dashboard/dashboard-view.tsx`, `ai-recommendations-panel.tsx`):** Personalized welcome banner, KPI stats, Recharts analytics charts, `AiRecommendationsPanel` with live match-score progress bars, and recent jobs/applications tables.

---

## 3. Database Models (`backend/prisma/schema.prisma`)

23 Prisma models across 14 migrations:
- `User`, `UserProfile`, `Skill`, `Resume`, `TailoredResume`
- `Company`, `Job`, `JobMatch`, `JobRecommendation`, `DiscoveryRun`, `JobSyncLog`
- `Application`, `ApplicationLog`, `Interview`
- `EmailMessage`, `GmailConnection`, `Notification`, `AutomationSetting`
- `AgentConversation`, `AgentMessage`, `AgentTask`, `AgentToolExecution`, `AgentMemory`

---

## 4. Mounted API Routers (`backend/src/app.ts`)

15 route groups mounted under `/api`:
- `/api/health`, `/api/auth`, `/api/profile`, `/api/resumes`
- `/api/jobs`, `/api/recommendations`, `/api/job-sync`, `/api/job-sources`
- `/api/agent`, `/api/automation`, `/api/applications`
- `/api/analytics`, `/api/dashboard`, `/api/notifications`, `/api/emails`

Key Agent endpoints: `POST /api/agent/chat`, `GET/DELETE /api/agent/conversations/:id`, `GET /api/agent/tasks`, `POST /api/agent/tasks/:id/cancel|retry`, `GET /api/agent/activity|tools|health|usage`, `GET/PUT/DELETE /api/agent/memory`, `GET/PATCH /api/agent/settings`.

---

## 5. Environment Variables (`backend/.env.example`)

- **Core:** `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CORS_ORIGIN`, `FRONTEND_URL`, `BACKEND_URL` (frontend)
- **AI & Web Search (optional):** `OPENAI_API_KEY`, `OPENAI_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`
- **Job APIs & Gmail (optional):** `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `RAPIDAPI_KEY`, `USAJOBS_API_KEY`, `USAJOBS_USER_AGENT`, `JOOBLE_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`

---

## 6. Build, Migration & Run Commands

```bash
# Install dependencies
npm install
npm --prefix backend install

# Database migrations & seed (alex@jobpilot.ai / DemoPass123!)
cd backend
npx prisma migrate deploy
npx prisma generate
npm run prisma:seed

# Local development
npm run dev                         # Next.js (:3000) + Express (:4000)
npm --prefix backend run worker:dev # BullMQ worker

# Verification
npm run typecheck
npm run lint
npm run build
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend test
```
