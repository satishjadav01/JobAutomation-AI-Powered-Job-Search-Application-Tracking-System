# JobPilot AI — Production Cloud Deployment Guide

This setup runs 24/7 even when your local machine and browser are switched off:
- **Frontend:** Next.js App Router on **Vercel**
- **Backend API:** Express.js on **Render** (`jobpilot-ai-backend`)
- **Always-On Worker:** BullMQ background worker on **Render** (`jobpilot-ai-worker`) running hourly job discovery (`0 * * * *`) and 5-minute Gmail inbox sync (`*/5 * * * *`)
- **PostgreSQL:** Managed serverless PostgreSQL on **Neon** (also stores uploaded PDF/DOCX `Resume.fileBytes` permanently)
- **Redis:** Managed TLS Redis on **Upstash** (`rediss://...`)

---

## 1. Provision Neon PostgreSQL
1. Create a PostgreSQL database on [neon.tech](https://neon.tech).
2. Copy the connection string (with `?sslmode=require`), e.g.:
   `postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`

## 2. Provision Upstash Redis
1. Create a Redis database on [upstash.com](https://upstash.com) (region close to Render Singapore, e.g. `ap-southeast-1`).
2. Copy the **TLS Redis URL** (`rediss://default:PASSWORD@xxx.upstash.io:6379`).

## 3. Configure Google Cloud Gmail OAuth 2.0 (Optional if using Direct App Password)
1. In Google Cloud Console → **APIs & Services → Credentials → OAuth 2.0 Client IDs** (Web application):
   - Authorized JavaScript origins: `https://<your-vercel-domain>.vercel.app`
   - Authorized redirect URI: `https://<your-render-backend>.onrender.com/api/emails/oauth/callback`
2. Enable **Gmail API** and configure minimum scopes:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
3. Copy `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## 4. Deploy Backend + Always-On Worker to Render
1. Push this repository to GitHub (`origin`).
2. In Render Dashboard → **New + → Blueprint**, select the repository (`render.yaml`).
3. Set the required secrets on **both** `jobpilot-ai-backend` and `jobpilot-ai-worker`:
   - `DATABASE_URL` = Neon PostgreSQL URL
   - `REDIS_URL` = Upstash `rediss://...` URL
   - `JWT_SECRET` & `TOKEN_ENCRYPTION_KEY` = identical 32+ char random secrets across both services
   - `FRONTEND_URL` = `https://<your-vercel-domain>.vercel.app`
   - `CORS_ORIGIN` = `https://<your-vercel-domain>.vercel.app`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<your-render-backend>.onrender.com/api/emails/oauth/callback`
   - Optional AI & Job API keys: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `RAPIDAPI_KEY`
4. Render automatically runs `npx prisma migrate deploy`, starts `jobpilot-ai-backend` (`/api/health`), and keeps `jobpilot-ai-worker` (`npm run worker`) running 24/7.

## 5. Deploy Frontend to Vercel
1. Import the GitHub repository in Vercel (Root Directory: `.`).
2. Set Environment Variable in Vercel Project Settings:
   - `BACKEND_URL` = `https://<your-render-backend>.onrender.com`
3. Deploy. Every `/api/*` request from the browser is securely proxied server-side by Next.js to Render.

## 6. Post-Deploy Verification
1. Visit `https://<your-render-backend>.onrender.com/api/health` and confirm:
   - `"database": "connected"`
   - `"redis": "connected"`
   - `"discoveryCron": "0 * * * *"`
   - `"gmailSyncCron": "*/5 * * * *"`
2. Open `https://<your-vercel-domain>.vercel.app/settings` → enable **Hourly Automatic Job Discovery** and upload your PDF/DOCX resume on `/resume`.
3. Connect Gmail on `/emails` (OAuth 2.0 or App Password) and verify **Worker: Running** on `/dashboard`.
