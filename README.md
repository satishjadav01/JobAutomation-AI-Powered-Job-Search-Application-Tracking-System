# JobPilot AI

JobPilot AI is a full-stack AI-powered career operations platform for discovering jobs, tracking applications, managing resumes, analyzing opportunities, handling recruiter emails, and monitoring job-search analytics.

**Live Application:** https://job-automation-ai-powered-job-searc.vercel.app  
**Live API Health:** https://job-automation-ai-powered-job-searc.vercel.app/api/health  
**Backend Service:** https://jobautomation-ai-powered-job-search-v5uf.onrender.com

## Overview

The project combines a modern Next.js frontend with an Express/PostgreSQL backend and an always-on BullMQ worker. It supports role discovery, match scoring, resume analysis, application automation, Gmail integration, notifications, and analytical dashboards.

## Key Features

- User registration, login, logout, JWT authentication, and profile management
- Job discovery and filtering by skills, location, work mode, salary, and posting date
- Resume upload and extraction for PDF/DOCX files
- Resume skill and experience analysis with AI/deterministic fallback support
- Job matching with generated materials and common application answers
- Application pipeline with a   pproval and submission workflows
- Gmail OAuth or direct app-password integration
- Email classification, synchronization, suggested replies, and send-reply support
- Dashboard KPIs, charts, timeline activity, and application analytics
- 30-minute automatic job synchronization (`*/30 * * * *`) with initial worker-startup sync, `JobSyncLog` history, and five-minute Gmail synchronization workers
- Automatic application submission (`autoApplyEnabled`) for Greenhouse, Lever, Ashby, and verified recruiter email channels without manual approval when enabled, with duplicate locking and safe `NEEDS_ATTENTION` handling on CAPTCHA/MFA/unanswered required fields
- Automation control endpoints (`/api/automation/start`, `/api/automation/stop`, `/api/automation/settings`, `/api/job-sync/start`, `/api/job-sync/status`, `/api/job-sync/history`)
- PostgreSQL-backed resume storage and application audit logs
- Responsive dashboard with dark/light themes

## Tech Stack

### Frontend

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS
- Radix UI
- Recharts
- Next Themes

### Backend

- Node.js
- Express 5
- TypeScript
- Prisma ORM
- PostgreSQL / Neon
- BullMQ
- Redis / Upstash
- Zod validation
- bcryptjs
- JWT authentication
- Helmet and CORS

### Infrastructure

- Vercel for frontend deployment
- Render for backend API and worker deployment
- Neon for managed PostgreSQL
- Upstash for managed Redis
- GitHub for source control and auto-deployments

## Architecture

```mermaid
flowchart LR
    Browser[Browser] --> Vercel[Next.js on Vercel]
    Vercel --> Proxy[/Server-side API Proxy /api/*]
    Proxy --> Render[Express API on Render]
    Render --> Neon[(Neon PostgreSQL)]
    Render --> Upstash[(Upstash Redis)]
    Worker[BullMQ Worker on Render] --> Neon
    Worker --> Upstash
    Worker --> Sources[Job Sources / Gmail]
```

The browser does not connect directly to backend secrets or database credentials. Next.js proxies `/api/*` requests to the Express service using `BACKEND_URL`.

## Application Routes

| Route           | Description                                 |
| --------------- | ------------------------------------------- |
| `/`             | Public landing page                         |
| `/login`        | Existing account login                      |
| `/register`     | New account registration                    |
| `/dashboard`    | Job-search overview and KPIs                |
| `/jobs`         | Job discovery and tracking                  |
| `/applications` | Application pipeline                        |
| `/resume`       | Resume management and analysis              |
| `/analytics`    | Performance and funnel analytics            |
| `/emails`       | Gmail and recruiter correspondence          |
| `/settings`     | Account, automation, and workspace settings |

## Backend API

The backend base path is `/api`.

Major endpoint groups:

- `/api/health`
- `/api/auth`
- `/api/profile`
- `/api/resumes`
- `/api/jobs`
- `/api/applications`
- `/api/dashboard`
- `/api/notifications`
- `/api/emails`

Detailed request and response documentation is available in [`backend/API_DOCS.md`](backend/API_DOCS.md).

## Local Development

### Prerequisites

- Node.js 20 or newer
- PostgreSQL database
- Redis server, optional for discovery and Gmail schedulers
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

Optional Redis and integration variables:

```env
REDIS_URL=redis://127.0.0.1:6379
DISCOVERY_CRON=0 * * * *
GMAIL_SYNC_CRON=*/5 * * * *
ADZUNA_APP_ID=
ADZUNA_APP_KEY=
RAPIDAPI_KEY=
GEMINI_API_KEY=
OPENAI_API_KEY=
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

Optional seed:

```bash
npm run prisma:seed
```

### 5. Start frontend and backend

From the repository root:

```bash
npm run dev
```

This launches the Next.js frontend and Express backend together.

Alternative direct commands:

```bash
npm run dev:next
npm run dev:backend
npm run worker:dev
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

## Database Operations

Utility scripts are available under [`backend/scripts`](backend/scripts):

- `check-production-users.cjs` — lists registered users and their job/application/resume counts
- `clean-production-data.cjs` — deletes all users and cascading application data

Run database utilities from `backend` with `DATABASE_URL` set:

```bash
cd backend
DATABASE_URL=... node scripts/check-production-users.cjs
DATABASE_URL=... node scripts/clean-production-data.cjs
```

The cleanup script should only be used intentionally because it permanently removes all user-owned data.

Useful Neon SQL query:

```sql
SELECT id, email, "fullName", "createdAt"
FROM "User"
ORDER BY "createdAt" DESC;
```

## Security

- Passwords are hashed using bcrypt
- JWT authentication supports cookies and Bearer tokens
- Sensitive Gmail tokens are encrypted
- Protected API routes validate authentication and ownership
- Zod validates request payloads
- Helmet and CORS protect the Express API
- Secrets are environment-only and not exposed through frontend code

## Testing

Run backend tests:

```bash
cd backend
npm test
```

Run frontend/backend type checking:

```bash
npm run typecheck
npm --prefix backend run typecheck
```

## Repository Structure

```text
src/                 Next.js frontend
backend/src/         Express API
backend/src/routes/  API route handlers
backend/src/services/Discovery, Gmail, AI, and application services
backend/prisma/      Prisma schema, migrations, and seed
scripts/             Workspace and database utility scripts
render.yaml          Render backend and worker configuration
vercel.json          Vercel build configuration
DEPLOYMENT.md        Production deployment guide
backend/API_DOCS.md  Backend API reference
```

## License

Add your preferred license before publishing the repository publicly.
