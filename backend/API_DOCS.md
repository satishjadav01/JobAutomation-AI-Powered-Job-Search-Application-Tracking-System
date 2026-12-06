# JobPilot AI Backend API Documentation

Base URL (direct Express): `http://127.0.0.1:4000/api`  
Frontend Proxy URL (Next.js same-origin): `/api/*` -> forwarded server-side via `BACKEND_URL` (no secrets exposed to browser code).

## Authentication & Security

- Passwords are hashed using `bcryptjs` (12 salt rounds).
- JWTs are signed with `JWT_SECRET` and issued both in an `httpOnly`, `SameSite=Lax` cookie (`jobpilot_token`) and in the JSON response (`data.token`).
- Protected routes accept either the `httpOnly` cookie or `Authorization: Bearer <token>`.
- `POST /api/auth/logout` clears the cookie and increments `User.tokenVersion` in PostgreSQL, immediately revoking active JWTs for that user.
- All payloads, query parameters, and route parameters are validated with **Zod**.

## Response Format

Success:
```json
{
  "success": true,
  "data": {}
}
```

Error:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": []
  }
}
```

---

## Endpoints

### Health
- `GET /api/health` — Public. Verifies Express + PostgreSQL connectivity (`SELECT 1`).

### Auth
- `POST /api/auth/register` — Public. Body: `{ fullName, email, password }`. Creates `User`, `UserProfile`, `AutomationSetting`, and welcome `Notification`. Returns `201`.
- `POST /api/auth/login` — Public. Body: `{ email, password }`. Verifies password and returns `{ user, token }`.
- `POST /api/auth/logout` — Clears auth cookie and revokes current session token (`tokenVersion += 1`).
- `GET /api/auth/me` — Protected. Returns authenticated user, profile, settings, and unread notification count.

### User Profile, Skills, Resumes & Settings (Protected)
- `GET /api/profile` — Returns `user`, `profile`, `skills`, `resumes`, and `automationSettings`.
- `PUT /api/profile` — Updates `fullName` and upserts `UserProfile` (`headline`, `location`, `targetRole`, `targetSalaryMin`, `targetSalaryMax`, `preferredWorkMode`, `bio`, `linkedinUrl`, `githubUrl`, `portfolioUrl`).
- `POST /api/profile/skills` — Upserts a `Skill` (`{ name, category?, proficiency?, yearsExp? }`).
- `DELETE /api/profile/skills/:skillId` — Deletes a `Skill` owned by the user.
- `GET /api/profile/resumes` — Lists user's `Resume` records.
- `POST /api/profile/resumes` — Creates a `Resume` (`{ title, fileName, fileUrl?, summary?, isPrimary? }`) and logs a `RESUME` entry.
- `DELETE /api/profile/resumes/:resumeId` — Deletes a `Resume` owned by the user.
- `GET /api/profile/settings` — Reads `AutomationSetting`.
- `PUT /api/profile/settings` — Updates `AutomationSetting` flags and thresholds.

### AI Resume Analyzer & Job Matching (Protected)
- `GET /api/resumes/status` — Returns configured backend AI provider status (`gemini`, `openai`, or `deterministic-fallback`).
- `GET /api/resumes` — Lists user resumes along with extracted skills, experience, and saved `JobMatch` records.
- `GET /api/resumes/:id` — Returns single resume with matched/recommended jobs.
- `POST /api/resumes/upload` — Accepts `multipart/form-data` (`file`: `.pdf` or `.docx`, optional `title`, `isPrimary`), extracts text, identifies technical skills and years of experience, stores results in PostgreSQL, and runs initial job matching.
- `POST /api/resumes/:id/match` — Compares resume skills & experience against user's jobs and saves `JobMatch` scores and `missingSkills` in PostgreSQL.
- `POST /api/resumes/:id/generate-materials` — Body: `{ jobId }`. Generates personalized cover letter and answers to common application questions and stores them in `JobMatch`.
- `PATCH /api/resumes/matches/:matchId` — Saves user edits to `coverLetter`, `commonAnswers`, or `notes`.
- `DELETE /api/resumes/:id` — Deletes resume owned by user.

### Jobs CRUD & Discovery (Protected)
- `GET /api/jobs?q=&skills=React,Next.js&location=&maxExperience=&minSalary=&last24h=true|false&workMode=REMOTE|HYBRID|ONSITE&status=NEW|SHORTLISTED|APPLIED|ARCHIVED&savedOnly=true|false&limit=50&offset=0`
- `GET /api/jobs/discovery/status` — Returns user preferences, latest `DiscoveryRun`, availability of all authorized sources (clearly flagging missing API keys), and BullMQ/Redis scheduler status.
- `POST /api/jobs/discover` — Triggers manual discovery across authorized career pages (Lever, Greenhouse) and public APIs (Remotive, Arbeitnow, plus Adzuna/JSearch when keys exist), deduplicates, detects jobs posted within 24 hours, and stores results in PostgreSQL.
- `POST /api/jobs/discovery/schedule` — Enables or disables the recurring BullMQ + Redis discovery job (`{ enabled, cron? }`). Returns `503 SCHEDULER_UNAVAILABLE` if Redis is offline.
- `GET /api/jobs/:id` — Returns single job with `Company`, `JobMatch`, and `Application` records.
- `POST /api/jobs` — Upserts `Company`, creates `Job`, optional `JobMatch`, and logs a `DISCOVERY` entry. Returns `201`.
- `PATCH /api/jobs/:id` — Updates job fields, company, bookmark (`isSaved`), status, or `matchScore`.
- `DELETE /api/jobs/:id` — Deletes job owned by user.

### Applications Automation & Tracking (Protected)
Statuses: `SAVED`, `READY_TO_APPLY`, `PENDING_APPROVAL`, `APPLIED`, `UNDER_REVIEW`, `INTERVIEW`, `REJECTED`, `SELECTED`, `FAILED`.
- `GET /api/applications?q=&status=&date=YYYY-MM-DD&limit=50&offset=0` — Lists applications with `statusCounts` across all 9 statuses.
- `GET /api/applications/matching-jobs` — Returns matched jobs with `existingApplication` duplicate indicator.
- `GET /api/applications/stats/summary` — Returns counts across all 9 statuses and employer responses.
- `GET /api/applications/report/daily?date=YYYY-MM-DD` — Daily application report with confirmed submissions, pending approvals, failures, and activity logs.
- `GET /api/applications/:id` — Returns full application details, cover letter, screening answers, `ApplicationLog[]`, and `EmailMessage[]`.
- `POST /api/applications/prepare` — Detects duplicates (`409 DUPLICATE_APPLICATION`), generates customized cover letter & Q&A if omitted, and creates application in `SAVED`, `READY_TO_APPLY`, or `PENDING_APPROVAL`.
- `POST /api/applications` — Enforces duplicate detection and refuses `APPLIED` unless `submissionConfirmed: true`.
- `POST /api/applications/:id/approve` — Grants manual approval and moves application to `READY_TO_APPLY`.
- `POST /api/applications/:id/submit` — Submits via `AUTHORIZED_API`, `PERMITTED_BROWSER`, or `MANUAL_CONFIRMATION`. Never marks `APPLIED` unless confirmed; halts and marks `FAILED` on CAPTCHA/MFA/restriction or unconfirmed API failures.
- `PATCH /api/applications/:id` — Updates editable cover letter, screening answers, notes, or stage status.
- `DELETE /api/applications/:id` — Deletes application owned by user.

### Dashboard, Notifications & Emails (Protected)
- `GET /api/dashboard/summary?range=7d|30d|90d|all` — Aggregates KPI stats, daily activity chart series, weekly search chart series, jobs, applications, and `ApplicationLog` timeline.
- `GET /api/notifications` — Lists user notifications.
- `PATCH /api/notifications/:id/read` — Marks single notification read.
- `POST /api/notifications/read-all` — Marks all notifications read.
- `GET /api/emails/status` — Returns Gmail OAuth 2.0 connection status (never exposing tokens) and email dashboard stats (`totalResponses`, `interviewInvitations`, `rejections`, `applicationConfirmations`, `pendingResponses`, `unreadCount`).
- `GET /api/emails/oauth/url` — Generates Gmail OAuth 2.0 authorization URL with minimum scopes (`gmail.readonly` + `gmail.send`) and signed `state` JWT.
- `GET /api/emails/oauth/callback` — Exchanges OAuth code, encrypts tokens with AES-256-GCM in PostgreSQL, and redirects to `/emails`.
- `DELETE /api/emails/oauth/disconnect` — Removes stored Gmail OAuth tokens.
- `POST /api/emails/sync` — Reads authorized Gmail messages, categorizes (`APPLICATION_CONFIRMATION`, `INTERVIEW_INVITATION`, `ASSESSMENT`, `REJECTION`, `OFFER_LETTER`, `OTHER`), matches applications, updates status when confident, and generates unapproved suggested replies.
- `GET /api/emails?category=&unreadOnly=&q=` — Lists `EmailMessage` records with category stats.
- `POST /api/emails` — Stores, classifies, matches, and generates suggested reply for an email message.
- `PATCH /api/emails/:id/reply` — Edits `suggestedReply` draft without sending.
- `POST /api/emails/:id/send-reply` — Requires `{ approved: true, replyText? }` and sends via Gmail API.
- `PATCH /api/emails/:id/read` — Marks an `EmailMessage` as read.
- `DELETE /api/emails/:id` — Deletes an `EmailMessage` owned by user.
