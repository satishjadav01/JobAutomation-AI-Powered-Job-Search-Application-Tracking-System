# JobPilot AI — System Architecture & Reference (`SYSTEM.md`)

**Live Frontend (Vercel):** https://job-automation-ai-powered-job-searc.vercel.app  
**Live Backend API (Render):** https://jobautomation-ai-powered-job-search-v5uf.onrender.com  
**Repository:** https://github.com/satishjadav01/JobAutomation-AI-Powered-Job-Search-Application-Tracking-System.git

---

## 1. High-Level Architecture

JobPilot AI is a full-stack autonomous job discovery, matching, application, and recruiter-email tracking platform:

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, shadcn/ui (Radix UI), Recharts, Next Themes — deployed on **Vercel**.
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
  - Supports **Greenhouse** API, **Lever** API, and **Recruiter Email** (via Gmail OAuth/SMTP with resume PDF/DOCX attached).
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

### Module 07 — Central Autonomous AI Agent (`backend/src/agents/orchestrator/`)
- **Orchestrator & Tools:** Natural-language intent planner (`agent-planner.ts` with OpenAI + deterministic fallback), executor (`agent-executor.ts` with step budgets & cooperative cancellation), 3-tier permission guard (`READ`, `CONTROLLED_WRITE`, `EXTERNAL_SIDE_EFFECT` in `agent-permissions.ts`), persistent `AgentMemory` (no secrets), and allowlisted tools wrapping discovery, Tavily/Brave web search, matching, company intelligence, recruiter outreach, auto-apply, Gmail sync, follow-ups, analytics, and system monitoring.
- **UI:** `/agent` (`AgentView`) with chat, suggested commands, live activity panel, task history, memory editor, tool catalog, and permission settings.

### Module 06 — AI Job Recommendation Engine
- **Scoring (`backend/src/services/recommendations/recommendation.service.ts`):** Required skills (30%), Experience (20%), Title relevance (15%), Location & work mode (10%), Salary compatibility (10%), Preferred skills (10%), User activity/preferences (5%).
- **Categories:** `BEST_MATCH`, `EXCELLENT_OPPORTUNITY`, `RECENTLY_DISCOVERED`, `REMOTE_OPPORTUNITY`, `RECOMMENDED_STARTUP`, `HIGH_SALARY`, `SKILLS_BASED`.
- **Smart Controls:** Excludes expired & applied jobs, deduplicates via `@@unique([userId, jobId])`, tracks clicks, saves, dismissals, and conversions; automatically refreshes after job discovery or profile/skill updates.

---

## 3. Database Models (`backend/prisma/schema.prisma`)

- `User`, `UserProfile`, `Skill`, `Resume`, `TailoredResume`
- `Company`, `Job`, `JobMatch`, `JobRecommendation`, `DiscoveryRun`, `JobSyncLog`
- `Application`, `ApplicationLog`, `Interview`
- `EmailMessage`, `GmailConnection`, `Notification`, `AutomationSetting`
- `AgentConversation`, `AgentMessage`, `AgentTask`, `AgentToolExecution`, `AgentMemory`

---

## 4. Key API Endpoints

- **Health & Auth:** `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Profile & Resumes:** `GET/PUT /api/profile`, `POST/DELETE /api/profile/skills`, `GET/POST /api/resumes`, `GET /api/resumes/:id/download`
- **Jobs, Recommendations & Sync:** `GET/POST /api/jobs`, `GET /api/jobs/matched`, `GET /api/jobs/discovered`, `GET /api/jobs/matches`, `POST /api/jobs/sync`, `GET /api/recommendations`, `GET /api/recommendations/top`, `GET /api/recommendations/stats`, `GET /api/recommendations/:id`, `POST /api/recommendations/:id/save|dismiss`, `POST /api/recommendations/refresh`, `POST /api/job-sync/start|run|stop|toggle`, `GET /api/job-sync/status|history`, `GET /api/job-sources`, `GET /api/job-sources/status`
- **Automation & Applications:** `GET/PUT /api/automation/settings`, `POST /api/automation/start|stop`, `GET /api/automation/status`, `GET/POST /api/applications`, `POST /api/applications/auto-apply`, `GET /api/applications/stats`, `GET /api/applications/:id/status`, `POST /api/applications/:id/retry`
- **Emails, Agent & Analytics:** `GET /api/emails`, `POST /api/emails/sync`, `GET /api/emails/classification`, `POST /api/emails/:id/generate-reply`, `POST /api/emails/:id/send-reply`, `POST /api/agent/chat`, `GET/DELETE /api/agent/conversations/:id`, `GET /api/agent/tasks`, `POST /api/agent/tasks/:id/cancel|retry`, `GET /api/agent/activity|tools|health|usage`, `GET/PUT/DELETE /api/agent/memory`, `GET/PUT /api/agent/settings`, `GET /api/analytics/overview|jobs|applications|interviews|resumes`, `GET /api/dashboard/summary`

---

## 5. Build, Migration & Run Commands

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
npm run dev                  # Next.js frontend (:3000)
npm --prefix backend run dev # Express API (:4000)
npm --prefix backend run worker:dev # BullMQ worker

# Verification
npm run typecheck
npm run lint
npm run build
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend test
```
