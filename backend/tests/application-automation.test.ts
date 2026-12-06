import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

test("Application Automation & Tracking workflows (pending, successful, failed, duplicates)", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  // Mock authorized ATS endpoint to test both 201 confirmed & 403 CAPTCHA failure
  let mockMode: "success" | "captcha" = "success";
  const mockAtsServer = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/apply") {
      if (mockMode === "success") {
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ received: true, id: "ats-123" }));
      } else {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "CAPTCHA verification required" }));
      }
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockAtsServer.listen(0, resolve));
  const mockAtsPort = (mockAtsServer.address() as AddressInfo).port;
  const mockApplyUrl = `http://127.0.0.1:${mockAtsPort}/apply`;

  const email = `app_auto_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";
  let job1Id = "";
  let job2Id = "";
  let job3Id = "";

  async function request<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: ApiJson<T> }> {
    const res = await fetch(`${baseUrl}${path}`, {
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
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAtsServer.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Setup user and three matching jobs", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Automation Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const jobsData = [
      {
        title: "React Developer",
        companyName: "AlphaCorp",
        location: "Surat, Gujarat",
        sourceUrl: "https://alphacorp.example.com/jobs/1",
        skills: ["React", "TypeScript"],
      },
      {
        title: "Next.js Engineer",
        companyName: "BetaCorp",
        location: "Remote India",
        sourceUrl: "https://betacorp.example.com/jobs/2",
        skills: ["Next.js", "Node.js"],
      },
      {
        title: "MERN Developer",
        companyName: "GammaCorp",
        location: "Bengaluru",
        sourceUrl: "https://gammacorp.example.com/jobs/3",
        skills: ["React", "Node.js", "MongoDB"],
      },
    ];

    const createdIds: string[] = [];
    for (const j of jobsData) {
      const res = await request<{ id: string }>("/jobs", {
        method: "POST",
        body: JSON.stringify(j),
      });
      assert.equal(res.status, 201);
      createdIds.push(res.body.data!.id);
    }
    [job1Id, job2Id, job3Id] = createdIds;
  });

  await t.test("Pending Approval workflow, duplicate detection, and unconfirmed Applied guard", async () => {
    // Guard: cannot create as APPLIED without submissionConfirmed
    const unconfirmedCreate = await request("/applications", {
      method: "POST",
      body: JSON.stringify({
        jobId: job1Id,
        status: "APPLIED",
      }),
    });
    assert.equal(unconfirmedCreate.status, 400);

    // Prepare application -> PENDING_APPROVAL with auto-generated cover letter & answers
    const prep = await request<{
      id: string;
      status: string;
      coverLetter: string;
      screeningAnswers: { question: string; answer: string }[];
      submissionConfirmed: boolean;
    }>("/applications/prepare", {
      method: "POST",
      body: JSON.stringify({ jobId: job1Id }),
    });
    assert.equal(prep.status, 201);
    assert.equal(prep.body.data?.status, "PENDING_APPROVAL");
    assert.equal(prep.body.data?.submissionConfirmed, false);
    assert.ok(prep.body.data?.coverLetter.includes("AlphaCorp"));
    assert.ok((prep.body.data?.screeningAnswers.length ?? 0) >= 3);

    const app1Id = prep.body.data!.id;

    // Duplicate detection (same jobId)
    const dup = await request("/applications/prepare", {
      method: "POST",
      body: JSON.stringify({ jobId: job1Id }),
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error?.code, "DUPLICATE_APPLICATION");

    // Guard: cannot PATCH to APPLIED before submission is confirmed
    const patchApplied = await request(`/applications/${app1Id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "APPLIED" }),
    });
    assert.equal(patchApplied.status, 400);

    // Submitting without manual approval pauses in PENDING_APPROVAL
    const paused = await request<{
      submitted: boolean;
      requiresApproval: boolean;
      application: { status: string; submissionConfirmed: boolean };
    }>(`/applications/${app1Id}/submit`, {
      method: "POST",
      body: JSON.stringify({ channel: "PERMITTED_BROWSER" }),
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.body.data?.submitted, false);
    assert.equal(paused.body.data?.requiresApproval, true);
    assert.equal(paused.body.data?.application.status, "PENDING_APPROVAL");

    // Grant manual approval -> READY_TO_APPLY
    const approved = await request<{ status: string; approvedByUser: boolean }>(
      `/applications/${app1Id}/approve`,
      { method: "POST" }
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data?.status, "READY_TO_APPLY");
    assert.equal(approved.body.data?.approvedByUser, true);

    // Permitted browser flow -> stays READY_TO_APPLY awaiting confirmation
    const browserPrep = await request<{
      submitted: boolean;
      awaitingConfirmation: boolean;
      launchUrl: string;
      application: { status: string; submissionConfirmed: boolean };
    }>(`/applications/${app1Id}/submit`, {
      method: "POST",
      body: JSON.stringify({ channel: "PERMITTED_BROWSER" }),
    });
    assert.equal(browserPrep.status, 200);
    assert.equal(browserPrep.body.data?.submitted, false);
    assert.equal(browserPrep.body.data?.awaitingConfirmation, true);
    assert.equal(browserPrep.body.data?.application.status, "READY_TO_APPLY");

    // User confirms submission -> APPLIED
    const confirmed = await request<{
      submitted: boolean;
      application: { status: string; submissionConfirmed: boolean };
    }>(`/applications/${app1Id}/submit`, {
      method: "POST",
      body: JSON.stringify({
        channel: "MANUAL_CONFIRMATION",
        confirmed: true,
      }),
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.data?.submitted, true);
    assert.equal(confirmed.body.data?.application.status, "APPLIED");
    assert.equal(confirmed.body.data?.application.submissionConfirmed, true);

    // Status progression: UNDER_REVIEW -> INTERVIEW -> SELECTED
    for (const nextStatus of ["UNDER_REVIEW", "INTERVIEW", "SELECTED"]) {
      const upd = await request<{ status: string }>(`/applications/${app1Id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      assert.equal(upd.status, 200);
      assert.equal(upd.body.data?.status, nextStatus);
    }
  });

  await t.test("Successful Authorized API submission workflow", async () => {
    mockMode = "success";
    const prep = await request<{ id: string }>("/applications/prepare", {
      method: "POST",
      body: JSON.stringify({
        jobId: job2Id,
        requestedStatus: "READY_TO_APPLY",
      }),
    });
    assert.equal(prep.status, 201);
    const app2Id = prep.body.data!.id;

    const submit = await request<{
      submitted: boolean;
      application: { status: string; submissionConfirmed: boolean; submissionChannel: string };
    }>(`/applications/${app2Id}/submit`, {
      method: "POST",
      body: JSON.stringify({
        channel: "AUTHORIZED_API",
        submissionEndpoint: mockApplyUrl,
      }),
    });
    assert.equal(submit.status, 200);
    assert.equal(submit.body.data?.submitted, true);
    assert.equal(submit.body.data?.application.status, "APPLIED");
    assert.equal(submit.body.data?.application.submissionConfirmed, true);
    assert.equal(
      submit.body.data?.application.submissionChannel,
      "AUTHORIZED_API"
    );
  });

  await t.test("Failed workflow: CAPTCHA / MFA restriction never bypassed or marked Applied", async () => {
    mockMode = "captcha";
    const prep = await request<{ id: string }>("/applications/prepare", {
      method: "POST",
      body: JSON.stringify({
        jobId: job3Id,
        requestedStatus: "READY_TO_APPLY",
      }),
    });
    assert.equal(prep.status, 201);
    const app3Id = prep.body.data!.id;

    // 1) Authorized API returns 403 CAPTCHA -> marks FAILED, never APPLIED
    const failApi = await request<{
      submitted: boolean;
      application: {
        status: string;
        submissionConfirmed: boolean;
        failureReason: string;
      };
    }>(`/applications/${app3Id}/submit`, {
      method: "POST",
      body: JSON.stringify({
        channel: "AUTHORIZED_API",
        submissionEndpoint: mockApplyUrl,
      }),
    });
    assert.equal(failApi.status, 200);
    assert.equal(failApi.body.data?.submitted, false);
    assert.equal(failApi.body.data?.application.status, "FAILED");
    assert.equal(failApi.body.data?.application.submissionConfirmed, false);
    assert.ok(failApi.body.data?.application.failureReason.includes("CAPTCHA"));

    // 2) Explicit CAPTCHA gate detection halts safely
    const captchaGate = await request<{
      submitted: boolean;
      blockedByRestriction: boolean;
      application: { status: string; submissionConfirmed: boolean };
    }>(`/applications/${app3Id}/submit`, {
      method: "POST",
      body: JSON.stringify({
        channel: "PERMITTED_BROWSER",
        detectedRestriction: "CAPTCHA",
      }),
    });
    assert.equal(captchaGate.status, 200);
    assert.equal(captchaGate.body.data?.submitted, false);
    assert.equal(captchaGate.body.data?.blockedByRestriction, true);
    assert.equal(captchaGate.body.data?.application.status, "FAILED");

    // 3) Daily Application Report reflects confirmed, failed, and selected counts
    const today = new Date().toISOString().slice(0, 10);
    const report = await request<{
      summary: { confirmedApplied: number; failed: number; activityLogsCount: number };
    }>(`/applications/report/daily?date=${today}`);
    assert.equal(report.status, 200);
    assert.equal(report.body.data?.summary.confirmedApplied, 2);
    assert.equal(report.body.data?.summary.failed, 1);
    assert.ok((report.body.data?.summary.activityLogsCount ?? 0) >= 6);
  });
});
