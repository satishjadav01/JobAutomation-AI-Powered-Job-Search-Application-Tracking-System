import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { WorkMode } from "@prisma/client";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { encryptSecret } from "../src/lib/crypto";
import { prisma } from "../src/lib/prisma";
import {
  formatCronFrequencyLabel,
  getNextCronDate,
} from "../src/lib/timezone";
import {
  buildGmailSchedulerId,
  buildSchedulerId,
  executeHourlyAutomationCycle,
  reconcileBullMqSchedulers,
  type SchedulerQueueAdapter,
} from "../src/queues/job-discovery.queue";
import { runJobDiscoveryForUser } from "../src/services/discovery/discovery.service";
import {
  classifyMatchScore,
  extractPublicRecruiterEmail,
} from "../src/services/discovery/matcher";
import type { SourceFetchResult } from "../src/services/discovery/sources";
import {
  setAppPasswordTransportForTests,
  type SendSmtpReplyParams,
} from "../src/services/gmail/imap-smtp";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

test("Hourly cron 0 * * * *, idempotent BullMQ scheduling, auto-queueing, recruiter email attachment, and dashboard metrics", async (t) => {
  const sentEmails: SendSmtpReplyParams[] = [];

  setAppPasswordTransportForTests({
    async verifyCredentials() {},
    async fetchRecentInboxMessages() {
      return [];
    },
    async sendReply(params) {
      sentEmails.push(params);
      return { messageId: `<outreach-${sentEmails.length}@gmail.com>` };
    },
  });

  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `hourly_e2e_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";
  let tempResumePath = "";

  async function request<T>(
    urlPath: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: ApiJson<T> }> {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as ApiJson<T>;
    return { status: res.status, body };
  }

  t.after(async () => {
    setAppPasswordTransportForTests(null);
    if (tempResumePath) {
      await fs.unlink(tempResumePath).catch(() => undefined);
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("30-minute cron */30 * * * * computes exact 30-minute runs in Asia/Kolkata", () => {
    assert.equal(env.DISCOVERY_CRON, "*/30 * * * *");
    assert.equal(env.APP_TIMEZONE, "Asia/Kolkata");
    assert.equal(formatCronFrequencyLabel("*/30 * * * *"), "Every 30 Minutes");

    // 2026-12-06T00:45:00+05:30 -> next 30-min ticks: 01:00, 01:30, 02:00+05:30
    const sample = new Date("2026-12-06T00:45:00+05:30");
    const tick1 = getNextCronDate("*/30 * * * *", "Asia/Kolkata", sample);
    const tick2 = getNextCronDate("*/30 * * * *", "Asia/Kolkata", tick1);
    const tick3 = getNextCronDate("*/30 * * * *", "Asia/Kolkata", tick2);

    assert.equal(
      tick1.toISOString(),
      new Date("2026-12-06T01:00:00+05:30").toISOString()
    );
    assert.equal(
      tick2.toISOString(),
      new Date("2026-12-06T01:30:00+05:30").toISOString()
    );
    assert.equal(
      tick3.toISOString(),
      new Date("2026-12-06T02:00:00+05:30").toISOString()
    );

    assert.equal(classifyMatchScore(95), "Excellent Match");
    assert.equal(classifyMatchScore(80), "Good Match");
    assert.equal(classifyMatchScore(60), "Average Match");
    assert.equal(classifyMatchScore(40), "Low Match");
  });

  await t.test("Scheduler reconciliation is idempotent across backend & Redis restarts", async () => {
    const store = new Map<
      string,
      { id: string; pattern: string; tz: string; next: number }
    >();

    // Simulate a leftover legacy 6-hour scheduler prior to restart
    store.set("legacy-6h-scheduler", {
      id: "legacy-6h-scheduler",
      pattern: "0 */6 * * *",
      tz: "UTC",
      next: Date.now() + 3600_000,
    });

    const mockQueue: SchedulerQueueAdapter = {
      async getJobSchedulers() {
        return Array.from(store.values());
      },
      async upsertJobScheduler(schedulerId, repeatOpts) {
        store.set(schedulerId, {
          id: schedulerId,
          pattern: repeatOpts.pattern,
          tz: repeatOpts.tz,
          next: getNextCronDate(repeatOpts.pattern, repeatOpts.tz).getTime(),
        });
      },
      async removeJobScheduler(schedulerId) {
        store.delete(schedulerId);
      },
    };

    const target = [
      { userId: "user-123", cronPattern: "0 * * * *", timezone: "Asia/Kolkata" },
    ];

    // Backend restart #1: removes legacy 6h schedule and creates exactly 1 hourly schedule
    const r1 = await reconcileBullMqSchedulers(mockQueue, target);
    assert.equal(r1.removed, 1);
    assert.equal(r1.activeCount, 1);

    // Backend restart #2 & #3: still exact count = 1, zero duplicates
    const r2 = await reconcileBullMqSchedulers(mockQueue, target);
    const r3 = await reconcileBullMqSchedulers(mockQueue, target);
    assert.equal(r2.activeCount, 1);
    assert.equal(r3.activeCount, 1);

    const saved = store.get(buildSchedulerId("user-123"));
    assert.ok(saved);
    assert.equal(saved.pattern, "0 * * * *");
    assert.equal(saved.tz, "Asia/Kolkata");

    // Simulated Redis restart (store wiped empty) -> worker startup restores exact count = 1
    store.clear();
    const afterRedisRestart = await reconcileBullMqSchedulers(mockQueue, target);
    assert.equal(afterRedisRestart.upserted, 1);
    assert.equal(afterRedisRestart.activeCount, 1);

    // 5-minute Gmail sync scheduler reconciliation & health telemetry
    assert.equal(env.GMAIL_SYNC_CRON, "*/5 * * * *");
    const gmailStore = new Map<
      string,
      { id: string; pattern: string; tz: string; next: number }
    >();
    const gmailMockQueue: SchedulerQueueAdapter = {
      async getJobSchedulers() {
        return Array.from(gmailStore.values());
      },
      async upsertJobScheduler(schedulerId, repeatOpts) {
        gmailStore.set(schedulerId, {
          id: schedulerId,
          pattern: repeatOpts.pattern,
          tz: repeatOpts.tz,
          next: getNextCronDate(repeatOpts.pattern, repeatOpts.tz).getTime(),
        });
      },
      async removeJobScheduler(schedulerId) {
        gmailStore.delete(schedulerId);
      },
    };
    const gmailTargets = [
      { userId: "user-123", cronPattern: "*/5 * * * *", timezone: "Asia/Kolkata" },
    ];
    const g1 = await reconcileBullMqSchedulers(gmailMockQueue, gmailTargets, {
      idBuilder: buildGmailSchedulerId,
      jobName: "periodic-gmail-sync",
      defaultCron: env.GMAIL_SYNC_CRON,
    });
    const g2 = await reconcileBullMqSchedulers(gmailMockQueue, gmailTargets, {
      idBuilder: buildGmailSchedulerId,
      jobName: "periodic-gmail-sync",
      defaultCron: env.GMAIL_SYNC_CRON,
    });
    assert.equal(g1.activeCount, 1);
    assert.equal(g2.activeCount, 1);
    assert.equal(
      gmailStore.get(buildGmailSchedulerId("user-123"))?.pattern,
      "*/5 * * * *"
    );

    const healthRes = await request<{
      status: string;
      database: string;
      discoveryCron: string;
      gmailSyncCron: string;
      timezone: string;
    }>("/health");
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.data?.database, "connected");
    assert.equal(healthRes.body.data?.discoveryCron, "*/30 * * * *");
    assert.equal(healthRes.body.data?.gmailSyncCron, "*/5 * * * *");
    assert.equal(healthRes.body.data?.timezone, "Asia/Kolkata");
  });

  await t.test("Hourly discovery queues matches, skips duplicates, sends recruiter email with resume, and updates dashboard", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Satish Hourly Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    // Configure settings: hourly discovery enabled, autonomous outreach enabled (approval off), daily limit = 2
    const settingsRes = await request("/profile/settings", {
      method: "PUT",
      body: JSON.stringify({
        autoDiscoverJobs: true,
        autoTailorResume: true,
        requireApprovalBeforeApply: false,
        dailyApplicationLimit: 2,
        minMatchScore: 70,
        timezone: "Asia/Kolkata",
      }),
    });
    assert.equal(settingsRes.status, 200);

    // Save a primary resume file on disk for attachment
    tempResumePath = path.join(os.tmpdir(), `satish-resume-${Date.now()}.pdf`);
    await fs.writeFile(tempResumePath, Buffer.from("%PDF-1.4\n%MockResume\n"));
    await prisma.resume.create({
      data: {
        userId,
        title: "MERN Stack Resume",
        fileName: "Satish_MERN_Resume.pdf",
        fileType: "PDF",
        fileSizeBytes: 24,
        storagePath: tempResumePath,
        extractedText: "React Next.js Node.js TypeScript MongoDB Express 2 years",
        extractedSkills: ["React", "Next.js", "Node.js", "TypeScript", "MongoDB"],
        experienceYears: 2,
        experienceLabel: "2+ years",
        isPrimary: true,
      },
    });

    // Save authorized Gmail connection
    await prisma.gmailConnection.create({
      data: {
        userId,
        authMethod: "APP_PASSWORD",
        gmailAddress: "satish.tester@gmail.com",
        encryptedAccessToken: encryptSecret("abcdabcdabcdabcd"),
        scope: "IMAP + SMTP (App Password)",
      },
    });

    // Public email extractor ignores no-reply and picks careers/hr email
    assert.equal(
      extractPublicRecruiterEmail(
        "Send questions to noreply@company.com or apply directly to careers@suratech.in",
        "https://suratech.in"
      ),
      "careers@suratech.in"
    );

    const mockFeed: SourceFetchResult[] = [
      {
        status: {
          sourceId: "lever:hourly-test",
          sourceName: "Hourly Test Careers",
          category: "company_career_page",
          status: "available",
          fetchedCount: 2,
          relevantCount: 2,
        },
        jobs: [
          {
            externalId: "hourly-job-1",
            source: "Lever:HourlyTest",
            sourceUrl: "https://jobs.lever.co/hourly/1",
            title: "Next.js & React.js Developer",
            companyName: "SuraTech Pvt Ltd",
            companyWebsite: "https://suratech.in",
            location: "Surat, Gujarat",
            workMode: WorkMode.REMOTE,
            employmentType: "Full-time",
            experienceRequired: "1.5+ years",
            experienceMinYears: 1.5,
            salaryMin: 350000,
            salaryMax: 450000,
            salaryDisplay: "₹3.5–4.5 LPA",
            skills: ["React", "Next.js", "Node.js", "TypeScript"],
            description:
              "We are hiring a Next.js & React.js developer. Email resumes to talent@suratech.in.",
            postedAt: new Date(),
          },
          {
            externalId: "hourly-job-2",
            source: "Remotive",
            sourceUrl: "https://remotive.com/jobs/hourly-2",
            title: "MERN Stack Developer",
            companyName: "PortalOnly Corp",
            location: "Remote India",
            workMode: WorkMode.REMOTE,
            employmentType: "Full-time",
            experienceRequired: "1.5+ years",
            experienceMinYears: 1.5,
            skills: ["React", "Node.js", "MongoDB"],
            description: "Apply through our web portal only (no email listed).",
            postedAt: new Date(),
          },
        ],
      },
    ];

    const run1 = await runJobDiscoveryForUser(userId, {
      triggerType: "SCHEDULED",
      sourceResultsOverride: mockFeed,
    });
    assert.equal(run1.newJobsInserted, 2);
    assert.equal(run1.duplicatesSkipped, 0);
    assert.equal(run1.queuedApplications, 2);
    assert.equal(run1.autoSubmittedCount, 1);
    assert.equal(run1.recruiterEmailsSent, 1);
    assert.equal(run1.failedCount, 0);

    // Verify resume attachment and recruiter email delivery
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, "talent@suratech.in");
    assert.equal(sentEmails[0].attachments?.length, 1);
    assert.equal(sentEmails[0].attachments?.[0].filename, "Satish_MERN_Resume.pdf");

    // Verify application states: SuraTech -> APPLIED (confirmed), PortalOnly -> READY_TO_APPLY (not falsely applied)
    const apps = await prisma.application.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(apps.length, 2);
    const suraApp = apps.find((a) => a.companyName === "SuraTech Pvt Ltd");
    const portalApp = apps.find((a) => a.companyName === "PortalOnly Corp");
    assert.equal(suraApp?.status, "APPLIED");
    assert.equal(suraApp?.submissionConfirmed, true);
    assert.equal(portalApp?.status, "READY_TO_APPLY");
    assert.equal(portalApp?.submissionConfirmed, false);

    // Second run with same feed must skip duplicates & send 0 duplicate emails
    const run2 = await runJobDiscoveryForUser(userId, {
      triggerType: "SCHEDULED",
      sourceResultsOverride: mockFeed,
    });
    assert.equal(run2.newJobsInserted, 0);
    assert.equal(run2.duplicatesSkipped, 2);
    assert.equal(run2.recruiterEmailsSent, 0);
    assert.equal(sentEmails.length, 1);

    // Verify Dashboard summary exposes all hourly telemetry accurately
    const dash = await request<{
      automation: {
        lastDiscoveryAt: string | null;
        nextDiscoveryAt: string | null;
        discoveryFrequency: string;
        discoveryCron: string;
        timezone: string;
        jobsFoundToday: number;
        newMatchingJobs: number;
        applicationsSubmittedToday: number;
        recruiterEmailsSentToday: number;
        failedTasks: number;
        workerStatus: string;
      };
    }>("/dashboard/summary?range=30d");

    assert.equal(dash.status, 200);
    const auto = dash.body.data!.automation;
    assert.ok(auto.lastDiscoveryAt);
    assert.ok(auto.nextDiscoveryAt);
    assert.equal(auto.discoveryFrequency, "Every 30 Minutes");
    assert.equal(auto.discoveryCron, "*/30 * * * *");
    assert.equal(auto.timezone, "Asia/Kolkata");
    assert.equal(auto.jobsFoundToday, 2);
    assert.equal(auto.newMatchingJobs, 2);
    assert.equal(auto.applicationsSubmittedToday, 1);
    assert.equal(auto.recruiterEmailsSentToday, 1);
    assert.equal(auto.failedTasks, 0);

    // #3: Verify PostgreSQL fileBytes persistence & /resumes/:id/download works without local disk file
    const storedPdfBytes = Buffer.from("%PDF-1.4\n%PersistentDbResume\n");
    const dbResume = await prisma.resume.findFirst({ where: { userId } });
    assert.ok(dbResume);
    await prisma.resume.update({
      where: { id: dbResume.id },
      data: {
        fileBytes: storedPdfBytes,
        storagePath: null,
      },
    });

    const resumesListRes = await request<{
      items: Record<string, unknown>[];
    }>("/resumes");
    assert.equal(resumesListRes.status, 200);
    assert.equal("fileBytes" in resumesListRes.body.data!.items[0], false);

    const downloadRes = await fetch(
      `${baseUrl}/resumes/${dbResume.id}/download`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers.get("content-type"), "application/pdf");
    const downloadedBuf = Buffer.from(await downloadRes.arrayBuffer());
    assert.equal(downloadedBuf.toString(), storedPdfBytes.toString());

    // #2: Manual recruiter email + Send with Resume on PortalOnly Corp
    assert.ok(portalApp);
    const draftRes = await request<{
      outreachSubject: string;
      outreachBody: string;
    }>(`/applications/${portalApp.id}/draft-email`, { method: "POST" });
    assert.equal(draftRes.status, 200);
    assert.ok(draftRes.body.data!.outreachSubject.includes("MERN Stack Developer"));

    const sendManualRes = await request<{
      sent: boolean;
      attachedResume: string | null;
      application: { status: string; submissionConfirmed: boolean; recruiterEmail: string };
    }>(`/applications/${portalApp.id}/send-email`, {
      method: "POST",
      body: JSON.stringify({
        recruiterEmail: "hr@portalonly.com",
        subject: draftRes.body.data!.outreachSubject,
        body: draftRes.body.data!.outreachBody,
        resumeId: dbResume.id,
      }),
    });
    assert.equal(sendManualRes.status, 200);
    assert.equal(sendManualRes.body.data?.sent, true);
    assert.equal(sendManualRes.body.data?.attachedResume, "Satish_MERN_Resume.pdf");
    assert.equal(sendManualRes.body.data?.application.status, "APPLIED");
    assert.equal(sendManualRes.body.data?.application.submissionConfirmed, true);
    assert.equal(sentEmails.length, 2);
    assert.equal(
      sentEmails[1].attachments?.[0].content.toString(),
      storedPdfBytes.toString()
    );

    // Duplicate manual outreach email must be blocked (409)
    const dupManualRes = await request(`/applications/${portalApp.id}/send-email`, {
      method: "POST",
      body: JSON.stringify({
        recruiterEmail: "hr@portalonly.com",
        subject: "Duplicate ping",
        body: "Should be rejected as duplicate outreach.",
      }),
    });
    assert.equal(dupManualRes.status, 409);

    // #1: Hourly background cycle automatically syncs Gmail inbox and updates matched status
    setAppPasswordTransportForTests({
      async verifyCredentials() {},
      async fetchRecentInboxMessages() {
        return [
          {
            externalMessageId: `<interview-portal-${Date.now()}@portalonly.com>`,
            threadId: "<portal-thread-1@portalonly.com>",
            sender: "hr@portalonly.com",
            recipient: "satish.tester@gmail.com",
            subject: "Interview Invitation: MERN Stack Developer at PortalOnly Corp",
            bodyPreview:
              "Hi Satish, we loved your resume! Please share your availability to schedule an interview for MERN Stack Developer at PortalOnly Corp.",
            receivedAt: new Date(),
          },
        ];
      },
      async sendReply(params) {
        sentEmails.push(params);
        return { messageId: `<outreach-${sentEmails.length}@gmail.com>` };
      },
    });

    const cycleRes = await executeHourlyAutomationCycle(userId, "SCHEDULED", {
      sourceResultsOverride: mockFeed,
    });
    assert.equal(cycleRes.gmailSync?.syncedCount, 1);
    assert.equal(cycleRes.gmailSync?.autoUpdatedApplications, 1);

    const portalAfterSync = await prisma.application.findUnique({
      where: { id: portalApp.id },
    });
    assert.equal(portalAfterSync?.status, "INTERVIEW");

    // Verify JobSyncLog, /job-sync/status, /job-sync/history, and /jobs/matched endpoints
    assert.ok(run1.syncLogId);
    const syncStatusRes = await request<{
      cron: string;
      frequencyLabel: string;
      latestSyncLog: { id: string; status: string; newJobsInserted: number } | null;
      stats: {
        totalJobsFound: number;
        newJobsToday: number;
        matchedJobs: number;
        appliedJobs: number;
      };
    }>("/job-sync/status");
    assert.equal(syncStatusRes.status, 200);
    assert.equal(syncStatusRes.body.data?.cron, "*/30 * * * *");
    assert.equal(syncStatusRes.body.data?.frequencyLabel, "Every 30 Minutes");
    assert.equal(syncStatusRes.body.data?.latestSyncLog?.status, "COMPLETED");
    assert.equal(syncStatusRes.body.data?.stats.totalJobsFound, 2);
    assert.equal(syncStatusRes.body.data?.stats.appliedJobs, 2);

    const syncHistoryRes = await request<{
      items: { id: string; status: string; jobsFetched: number }[];
      total: number;
    }>("/job-sync/history?limit=10");
    assert.equal(syncHistoryRes.status, 200);
    assert.ok((syncHistoryRes.body.data?.items.length ?? 0) >= 2);

    const matchedJobsRes = await request<{
      items: { id: string; matchLabel: string | null }[];
      total: number;
    }>("/jobs/matched?minScore=50");
    assert.equal(matchedJobsRes.status, 200);
    assert.equal(matchedJobsRes.body.data?.items.length, 2);
    assert.ok(matchedJobsRes.body.data?.items[0].matchLabel);
  });
});
