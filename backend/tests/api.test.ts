import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

test("JobPilot AI Backend API end-to-end suite", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const testEmail = `e2e_${Date.now()}@jobpilot.ai`;
  const testPassword = "StrongPassword123!";
  let token = "";
  let userId = "";
  let createdJobId = "";
  let createdJob2Id = "";
  let createdResumeId = "";
  let createdSkillId = "";
  let createdAppId = "";

  async function request<T>(
    path: string,
    init: RequestInit = {},
    bearer?: string
  ): Promise<{ status: number; body: ApiJson<T>; cookie: string | null }> {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as ApiJson<T>;
    return { status: res.status, body, cookie: res.headers.get("set-cookie") };
  }

  t.after(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("GET /api/health returns ok and connected database", async () => {
    const res = await request<{ status: string; database: string }>("/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data?.database, "connected");
  });

  await t.test("Protected endpoints reject unauthenticated requests", async () => {
    const res = await request("/jobs");
    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
  });

  await t.test("POST /api/auth/register validates and creates user", async () => {
    const invalid = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ fullName: "A", email: "bad", password: "123" }),
    });
    assert.equal(invalid.status, 400);

    const created = await request<{
      user: { id: string; email: string; fullName: string };
      token: string;
    }>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        fullName: "Test Engineer",
        email: testEmail,
        password: testPassword,
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.success, true);
    assert.ok(created.body.data?.token);
    assert.ok(created.cookie?.includes("jobpilot_token="));

    userId = created.body.data!.user.id;
    token = created.body.data!.token;

    const dup = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        fullName: "Test Engineer",
        email: testEmail,
        password: testPassword,
      }),
    });
    assert.equal(dup.status, 409);
  });

  await t.test("POST /api/auth/login and GET /api/auth/me", async () => {
    const badLogin = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: "wrong-password" }),
    });
    assert.equal(badLogin.status, 401);

    const login = await request<{ token: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: testPassword }),
    });
    assert.equal(login.status, 200);
    token = login.body.data!.token;

    const me = await request<{ email: string }>("/auth/me", {}, token);
    assert.equal(me.status, 200);
    assert.equal(me.body.data?.email, testEmail);
  });

  await t.test("Profile, skills, resumes, and automation settings CRUD", async () => {
    const updateProfile = await request<{ profile: { targetRole: string } }>(
      "/profile",
      {
        method: "PUT",
        body: JSON.stringify({
          fullName: "Test Staff Engineer",
          targetRole: "Staff Backend Engineer",
          location: "Remote",
        }),
      },
      token
    );
    assert.equal(updateProfile.status, 200);
    assert.equal(
      updateProfile.body.data?.profile.targetRole,
      "Staff Backend Engineer"
    );

    const skill = await request<{ id: string; name: string }>(
      "/profile/skills",
      {
        method: "POST",
        body: JSON.stringify({ name: "PostgreSQL", proficiency: 92 }),
      },
      token
    );
    assert.equal(skill.status, 201);
    createdSkillId = skill.body.data!.id;

    const resume = await request<{ id: string }>(
      "/profile/resumes",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Backend Resume",
          fileName: "Backend_v1.pdf",
          isPrimary: true,
        }),
      },
      token
    );
    assert.equal(resume.status, 201);
    createdResumeId = resume.body.data!.id;

    const settings = await request<{ dailyApplicationLimit: number }>(
      "/profile/settings",
      {
        method: "PUT",
        body: JSON.stringify({ dailyApplicationLimit: 15, compactDensity: true }),
      },
      token
    );
    assert.equal(settings.status, 200);
    assert.equal(settings.body.data?.dailyApplicationLimit, 15);

    const fullProfile = await request<{
      skills: { id: string }[];
      resumes: { id: string }[];
    }>("/profile", {}, token);
    assert.equal(fullProfile.status, 200);
    assert.equal(fullProfile.body.data?.skills.length, 1);
    assert.equal(fullProfile.body.data?.resumes.length, 1);
  });

  await t.test("Jobs CRUD and filtering", async () => {
    const job1 = await request<{ id: string; title: string }>(
      "/jobs",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Staff Platform Engineer",
          companyName: "TestCorp",
          location: "San Francisco, CA",
          workMode: "REMOTE",
          salaryDisplay: "$200k - $240k",
          matchScore: 95,
          isSaved: true,
        }),
      },
      token
    );
    assert.equal(job1.status, 201);
    createdJobId = job1.body.data!.id;

    const job2 = await request<{ id: string }>(
      "/jobs",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Temporary Role",
          companyName: "DeleteMeCorp",
          location: "Austin, TX",
          workMode: "ONSITE",
        }),
      },
      token
    );
    assert.equal(job2.status, 201);
    createdJob2Id = job2.body.data!.id;

    const list = await request<{ items: { id: string }[]; total: number }>(
      "/jobs?workMode=REMOTE&q=Platform",
      {},
      token
    );
    assert.equal(list.status, 200);
    assert.equal(list.body.data?.total, 1);

    const patched = await request<{ status: string }>(
      `/jobs/${createdJobId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ status: "SHORTLISTED" }),
      },
      token
    );
    assert.equal(patched.status, 200);
    assert.equal(patched.body.data?.status, "SHORTLISTED");

    const del = await request(`/jobs/${createdJob2Id}`, { method: "DELETE" }, token);
    assert.equal(del.status, 200);
  });

  await t.test("Applications CRUD, stats, dashboard, notifications, emails", async () => {
    const appRes = await request<{ id: string; status: string }>(
      "/applications",
      {
        method: "POST",
        body: JSON.stringify({
          jobId: createdJobId,
          resumeId: createdResumeId,
          status: "PENDING",
          employerResponse: "Submitted via Greenhouse",
        }),
      },
      token
    );
    assert.equal(appRes.status, 201);
    createdAppId = appRes.body.data!.id;

    const updatedApp = await request<{ status: string }>(
      `/applications/${createdAppId}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          status: "INTERVIEW",
          employerResponse: "Recruiter screen booked",
        }),
      },
      token
    );
    assert.equal(updatedApp.status, 200);
    assert.equal(updatedApp.body.data?.status, "INTERVIEW");

    const stats = await request<{ interviews: number; totalApplications: number }>(
      "/applications/stats/summary",
      {},
      token
    );
    assert.equal(stats.status, 200);
    assert.equal(stats.body.data?.interviews, 1);

    const dashboard = await request<{
      metrics: { totalJobsFound: number; interviews: number };
      logs: unknown[];
    }>("/dashboard/summary?range=30d", {}, token);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.data?.metrics.totalJobsFound, 1);
    assert.equal(dashboard.body.data?.metrics.interviews, 1);
    assert.ok((dashboard.body.data?.logs.length ?? 0) >= 2);

    const emailRes = await request<{ id: string }>(
      "/emails",
      {
        method: "POST",
        body: JSON.stringify({
          applicationId: createdAppId,
          sender: "recruiter@testcorp.com",
          recipient: testEmail,
          subject: "Interview Invitation",
          bodyPreview: "Please share your availability.",
        }),
      },
      token
    );
    assert.equal(emailRes.status, 201);

    const notifRes = await request<{ updated: boolean }>(
      "/notifications/read-all",
      { method: "POST" },
      token
    );
    assert.equal(notifRes.status, 200);

    const delApp = await request(
      `/applications/${createdAppId}`,
      { method: "DELETE" },
      token
    );
    assert.equal(delApp.status, 200);

    const delSkill = await request(
      `/profile/skills/${createdSkillId}`,
      { method: "DELETE" },
      token
    );
    assert.equal(delSkill.status, 200);

    const delResume = await request(
      `/profile/resumes/${createdResumeId}`,
      { method: "DELETE" },
      token
    );
    assert.equal(delResume.status, 200);
  });

  await t.test("POST /api/auth/logout revokes JWT tokenVersion", async () => {
    const logoutRes = await request("/auth/logout", { method: "POST" }, token);
    assert.equal(logoutRes.status, 200);

    const afterLogout = await request("/auth/me", {}, token);
    assert.equal(afterLogout.status, 401);
  });
});
