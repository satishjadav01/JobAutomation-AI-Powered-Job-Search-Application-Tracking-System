# JobPilot AI

JobPilot AI is a full-stack AI-powered career operations platform for autonomous job discovery, AI job recommendations, resume analysis, automated application submission, recruiter email tracking, and career analytics.

**Live Application:** https://job-automation-ai-powered-job-searc.vercel.app  
**Live API Health:** https://job-automation-ai-powered-job-searc.vercel.app/api/health  
**Backend Service:** https://jobautomation-ai-powered-job-search-v5uf.onrender.com  
**Architecture Reference:** [`SYSTEM.md`](SYSTEM.md)

## Overview

The project combines a responsive Next.js 15 SaaS frontend (installable as a Mobile PWA) with an Express 5 / PostgreSQL backend and an always-on BullMQ worker. It includes a **Central Autonomous AI Agent** (`/agent`) that orchestrates global web search, job discovery, resume matching, company intelligence, recruiter outreach, auto-apply, Gmail triage, and system monitoring.

## Key Features

- **Central Autonomous AI Agent (`/agent`):** Natural-language command center with OpenAI planning & summary synthesis (plus deterministic fallback), 3-tier permission guard (`READ`, `CONTROLLED_WRITE`, `EXTERNAL_SIDE_EFFECT`), persistent `AgentMemory`, task history & cancellation, **Company Intelligence**, **Recruiter Finder**, and one-click **Enable Autonomous / Find & Auto-Apply** mode.
- **Live Global Web Search & Job Discovery:** Searches **Greenhouse**, **Lever**, **Ashby**, **Remotive**, **Arbeitnow**, **Hacker News**, plus optional keyed APIs (**Tavily**, **Brave Search**, **Adzuna**, **JSearch**, **USAJOBS**, **Jooble**) with 4-layer deduplication and 30-minute automatic sync (`*/30 * * * *`).
- **AI Job Recommendation Engine (`/recommendations`):** 7-factor weighted scoring (`Required Skills 30%`, `Experience 20%`, `Title Relevance 15%`, `Location/Work Mode 10%`, `Salary 10%`, `Preferred Skills 10%`, `Preferences/Activity 5%`), categories (`Best Matches`, `Remote Opportunities`, `High Salary`, etc.), save/dismiss/click analytics, and Dashboard preview widget.
- **Resume Analyzer & Matching (`/resume`):** PDF and DOCX upload, skill/experience extraction, tailored cover letters, and Q&A generation.
- **Automated Application Submission (`/applications`):** Supports Greenhouse, Lever, Ashby, and verified Recruiter Email channels with per-job locking, duplicate prevention, daily limits, and safe `NEEDS_ATTENTION` stops on CAPTCHA/MFA/login walls.
- **Gmail OAuth 2.0 & App Password Integration (`/emails`):** AES-encrypted credentials, 5-minute inbox sync (`*/5 * * * *`), AI email classification, interview detail extraction, and approval-gated reply drafts.
- **Modern Responsive SaaS UI & PWA:** Dark-navy and light themes, collapsible sidebar, `⌘K` global search, mobile bottom navigation, responsive tables, Framer Motion toast notifications, **Crystal Chime** Web Audio notification tone (`POST /api/notifications/test`), and installable Mobile PWA (`src/app/manifest.ts`).

## Tech Stack

### Frontend

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS
- shadcn/ui (Radix UI)
- Framer Motion
- Recharts
- Lucide React & Next Themes

### Backend

- Node.js
- Express 5
- TypeScript
- Prisma ORM (23 models)
- PostgreSQL / Neon
- BullMQ (`job-discovery`, `gmail-sync`, `job-matching`, `job-recommendation`, `agent-tasks`, `auto-apply`, `application-tracking`, `job-expiration`)
- Redis / Upstash
- Zod validation, bcryptjs, JWT, Helmet, CORS

### Infrastructure

- Vercel for frontend deployment
- Render for backend API and worker deployment
- Neon for managed PostgreSQL
- Upstash for managed Redis
- GitHub for source control and auto-deployments

## Architecture

```mermaid
flowchart LR
    Browser[Browser / Mobile PWA] --> Vercel[Next.js on Vercel]
    Vercel --> Proxy[/Server-side API Proxy /api/*]
    Proxy --> Render[Express API on Render]
    Render --> Neon[(Neon PostgreSQL)]
    Render --> Upstash[(Upstash Redis)]
    Worker[BullMQ Worker on Render] --> Neon
    Worker --> Upstash
    Worker --> Sources[Job Sources / Web Search / Gmail]
```

The browser does not connect directly to backend secrets or database credentials. Next.js proxies `/api/*` requests to the Express service using `BACKEND_URL`.

## Application Routes

| Route                | Description                                        |
| -------------------- | -------------------------------------------------- |
| `/`                  | Public landing page                                |
| `/login`             | Existing account login                             |
| `/register`          | New account registration                           |
| `/dashboard`         | Overview, KPIs, charts, and AI recommendations     |
| `/agent`             | Central AI Agent, Company Intel & Recruiter Finder |
| `/jobs`              | Job discovery and tracking                         |
| `/recommendations`   | AI-ranked job recommendations dashboard            |
| `/applications`      | Application & interview tracker                    |
| `/applications/[id]` | Application detail, logs, and retry controls       |
| `/resume`            | Resume management and analysis                     |
| `/analytics`         | Performance and funnel analytics                   |
| `/emails`            | Gmail and recruiter correspondence                 |
| `/settings`          | Account, automation, and workspace settings        |

## Backend API

The backend base path is `/api`.

Major endpoint groups:

- `/api/health`
- `/api/auth`
- `/api/profile`
- `/api/resumes`
- `/api/jobs`
- `/api/recommendations`
- `/api/agent`
- `/api/job-sync`
- `/api/job-sources`
- `/api/automation`
- `/api/applications`
- `/api/analytics`
- `/api/dashboard`
- `/api/notifications`
- `/api/emails`

Detailed documentation is available in [`SYSTEM.md`](SYSTEM.md) and [`backend/API_DOCS.md`](backend/API_DOCS.md).

## Local Development

### Prerequisites

- Node.js 20 or newer
- PostgreSQL database
- Redis server (optional for local discovery, agent queue, and Gmail schedulers)
- npm

### 1. Install dependencies

```bash
npm install
npm --prefix backend install
```

### 2. Configure frontend environment

Create a `.env.local` file in the repository root:

```env
BACKEND_URL=http://127.0.0.1:4000
```

### 3. Configure backend environment

Create `backend/.env` using [`backend/.env.example`](backend/.env.example) as a template.

Required variables:

```env
DATABASE_URL=postgresql://user:password@localhost:5432/jobpilot
JWT_SECRET=replace-with-a-32-character-random-secret
TOKEN_ENCRYPTION_KEY=replace-with-a-32-character-random-secret
CORS_ORIGIN=http://localhost:3000
FRONTEND_URL=http://localhost:3000
```

Optional Redis, AI, Web Search, and Job API variables:

```env
REDIS_URL=redis://127.0.0.1:6379
DISCOVERY_CRON=*/30 * * * *
GMAIL_SYNC_CRON=*/5 * * * *
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
GEMINI_API_KEY=
TAVILY_API_KEY=
BRAVE_SEARCH_API_KEY=
ADZUNA_APP_ID=
ADZUNA_APP_KEY=
RAPIDAPI_KEY=
USAJOBS_API_KEY=
USAJOBS_USER_AGENT=
JOOBLE_API_KEY=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://127.0.0.1:4000/api/emails/oauth/callback
```

### 4. Generate Prisma client and migrate

```bash
cd backend
npx prisma generate
npx prisma migrate deploy
```

Optional seed (`alex@jobpilot.ai` / `DemoPass123!`):

```bash
npm run prisma:seed
```

### 5. Start frontend and backend

From the repository root:

```bash
npm run dev
```

This launches the Next.js frontend (`:3000`) and Express backend (`:4000`) together.

Alternative direct commands:

```bash
npm run dev:next
npm run dev:backend
npm --prefix backend run worker:dev
```

## Production Deployment

Production deployment instructions are documented in [`DEPLOYMENT.md`](DEPLOYMENT.md).

Production services:

- Frontend: Vercel
- API: Render Web Service
- Worker: Render Background Worker
- Database: Neon PostgreSQL
- Queue: Upstash Redis

Backend environment variables must be configured on both Render API and worker services where applicable.

## Security

- Passwords are hashed using bcrypt
- JWT authentication supports cookies and Bearer tokens with `tokenVersion` revocation
- Sensitive Gmail tokens and App Passwords are AES-encrypted at rest
- 3-tier AI Agent permission enforcement (`READ`, `CONTROLLED_WRITE`, `EXTERNAL_SIDE_EFFECT`)
- Protected API routes validate authentication and ownership
- Zod validates request payloads; Helmet and CORS protect the Express API

## Testing

Run backend end-to-end tests:

```bash
npm --prefix backend test
```

Run frontend/backend type checking and lint:

```bash
npm run typecheck
npm run lint
npm --prefix backend run typecheck
```

## Repository Structure

```text
src/                       Next.js App Router frontend & PWA
backend/src/               Express 5 API & BullMQ workers
backend/src/agents/        Central Autonomous AI Agent orchestrator & tools
backend/src/routes/        API route handlers
backend/src/services/      Discovery, recommendations, Gmail, AI & portal submitter
backend/prisma/            Prisma schema, migrations, and seed
scripts/                   Workspace, launcher, and database utility scripts
render.yaml                Render backend and worker configuration
vercel.json                Vercel build configuration
SYSTEM.md                  System architecture reference
DEPLOYMENT.md              Production deployment guide
backend/API_DOCS.md        Backend API reference
```43

## License

Add your preferred license before publishing the repository publicly.
