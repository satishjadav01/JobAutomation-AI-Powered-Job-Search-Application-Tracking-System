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

  const ts = Date.now();
  const testEmail = `e2e_${ts}@jobpilot.ai`;
  const otherEmail = `other_${ts}@jobpilot.ai`;
  const testPassword = "StrongPassword123!";
  let token = "";
  let otherToken = "";
  let userId = "";
  let otherUserId = "";
  let createdJobId = "";
  let createdJob2Id = "";
  let createdResumeId = "";
  let createdSkillId = "";
  let createdAppId = "";
  let createdEmailId = "";

  async function request<T>(
    path: string,
    init: RequestInit = {},
    bearer?: string,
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
    for (const id of [userId, otherUserId]) {
      if (id) {
        await prisma.user.delete({ where: { id } }).catch(() => undefined);
      }
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("GET /api/health & 404 & malformed JSON handling", async () => {
    const res = await request<{ status: string; database: string }>("/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data?.database, "connected");

    const notFound = await request("/does-not-exist");
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.error?.code, "ROUTE_NOT_FOUND");

    const rawRes = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    assert.equal(rawRes.status, 400);
    const rawJson = (await rawRes.json()) as ApiJson;
    assert.equal(rawJson.error?.code, "INVALID_JSON");
  });

  await t.test(
    "Protected endpoints reject unauthenticated requests",
    async () => {
      for (const path of [
        "/auth/me",
        "/profile",
        "/jobs",
        "/applications",
        "/dashboard/summary",
        "/notifications",
        "/emails",
      ]) {
        const res = await request(path);
        assert.equal(res.status, 401, `Expected 401 for ${path}`);
      }
    },
  );

  await t.test(
    "POST /api/auth/register validates and creates users",
    async () => {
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

      const other = await request<{
        user: { id: string };
        token: string;
      }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          fullName: "Other User",
          email: otherEmail,
          password: testPassword,
        }),
      });
      assert.equal(other.status, 201);
      otherUserId = other.body.data!.user.id;
      otherToken = other.body.data!.token;

      const dup = await request("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          fullName: "Test Engineer",
          email: testEmail,
          password: testPassword,
        }),
      });
      assert.equal(dup.status, 409);
    },
  );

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

  await t.test(
    "Profile, skills, resumes, and automation settings CRUD",
    async () => {
      const badSalary = await request(
        "/profile",
        {
          method: "PUT",
          body: JSON.stringify({
            targetSalaryMin: 250000,
            targetSalaryMax: 100000,
          }),
        },
        token,
      );
      assert.equal(badSalary.status, 400);

      const updateProfile = await request<{ profile: { targetRole: string } }>(
        "/profile",
        {
          method: "PUT",
          body: JSON.stringify({
            fullName: "Test Staff Engineer",
            targetRole: "Staff Backend Engineer",
            location: "Remote",
            linkedinUrl: "",
          }),
        },
        token,
      );
      assert.equal(updateProfile.status, 200);
      assert.equal(
        updateProfile.body.data?.profile.targetRole,
        "Staff Backend Engineer",
      );

      const skill = await request<{ id: string; name: string }>(
        "/profile/skills",
        {
          method: "POST",
          body: JSON.stringify({ name: "PostgreSQL", proficiency: 92 }),
        },
        token,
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
        token,
      );
      assert.equal(resume.status, 201);
      createdResumeId = resume.body.data!.id;

      const resumes = await request<{ id: string }[]>(
        "/profile/resumes",
        {},
        token,
      );
      assert.equal(resumes.status, 200);
      assert.equal(resumes.body.data?.length, 1);

      const settingsGet = await request<{ dailyApplicationLimit: number }>(
        "/profile/settings",
        {},
        token,
      );
      assert.equal(settingsGet.status, 200);

      const settings = await request<{ dailyApplicationLimit: number }>(
        "/profile/settings",
        {
          method: "PUT",
          body: JSON.stringify({
            dailyApplicationLimit: 15,
            compactDensity: true,
          }),
        },
        token,
      );
      assert.equal(settings.status, 200);
      assert.equal(settings.body.data?.dailyApplicationLimit, 15);
    },
  );

  await t.test(
    "Jobs CRUD, validation, filtering, and ownership isolation",
    async () => {
      const badJobSalary = await request(
        "/jobs",
        {
          method: "POST",
          body: JSON.stringify({
            title: "Invalid Salary Job",
            companyName: "TestCorp",
            location: "Remote",
            salaryMin: 200000,
            salaryMax: 100000,
          }),
        },
        token,
      );
      assert.equal(badJobSalary.status, 400);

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
            companyWebsite: "",
            sourceUrl: "",
            matchScore: 95,
            isSaved: true,
          }),
        },
        token,
      );
      assert.equal(job1.status, 201);
      createdJobId = job1.body.data!.id;

      const getSingle = await request<{ id: string }>(
        `/jobs/${createdJobId}`,
        {},
        token,
      );
      assert.equal(getSingle.status, 200);

      // Other user cannot read or mutate this job
      const crossRead = await request(`/jobs/${createdJobId}`, {}, otherToken);
      assert.equal(crossRead.status, 404);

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
        token,
      );
      assert.equal(job2.status, 201);
      createdJob2Id = job2.body.data!.id;

      const list = await request<{ items: { id: string }[]; total: number }>(
        "/jobs?workMode=REMOTE&q=Platform",
        {},
        token,
      );
      assert.equal(list.status, 200);
      assert.equal(list.body.data?.total, 1);

      const patched = await request<{ status: string }>(
        `/jobs/${createdJobId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: "SHORTLISTED", sourceUrl: "" }),
        },
        token,
      );
      assert.equal(patched.status, 200);
      assert.equal(patched.body.data?.status, "SHORTLISTED");

      const del = await request(
        `/jobs/${createdJob2Id}`,
        { method: "DELETE" },
        token,
      );
      assert.equal(del.status, 200);
    },
  );

  await t.test(
    "Applications CRUD, empty-string FK handling, dashboard, notifications, emails",
    async () => {
      const appRes = await request<{ id: string; status: string }>(
        "/applications",
        {
          method: "POST",
          body: JSON.stringify({
            jobId: createdJobId,
            resumeId: "",
            status: "PENDING_APPROVAL",
            employerResponse: "Submitted via Greenhouse",
          }),
        },
        token,
      );
      assert.equal(appRes.status, 201);
      createdAppId = appRes.body.data!.id;

      const appsList = await request<{
        items: { id: string }[];
        total: number;
      }>("/applications?status=PENDING_APPROVAL", {}, token);
      assert.equal(appsList.status, 200);
      assert.equal(appsList.body.data?.total, 1);

      const appDetail = await request<{ id: string }>(
        `/applications/${createdAppId}`,
        {},
        token,
      );
      assert.equal(appDetail.status, 200);

      const updatedApp = await request<{ status: string }>(
        `/applications/${createdAppId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            resumeId: createdResumeId,
            status: "INTERVIEW",
            employerResponse: "Recruiter screen booked",
          }),
        },
        token,
      );
      assert.equal(updatedApp.status, 200);
      assert.equal(updatedApp.body.data?.status, "INTERVIEW");

      const stats = await request<{
        interviews: number;
        totalApplications: number;
      }>("/applications/stats/summary", {}, token);
      assert.equal(stats.status, 200);
      assert.equal(stats.body.data?.interviews, 1);

      for (const range of ["7d", "30d", "90d", "all"]) {
        const dashboard = await request<{
          metrics: { totalJobsFound: number; interviews: number };
          logs: unknown[];
        }>(`/dashboard/summary?range=${range}`, {}, token);
        assert.equal(dashboard.status, 200);
        assert.equal(dashboard.body.data?.metrics.totalJobsFound, 1);
        assert.equal(dashboard.body.data?.metrics.interviews, 1);
      }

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
        token,
      );
      assert.equal(emailRes.status, 201);
      createdEmailId = emailRes.body.data!.id;

      const emailsList = await request<{ items: { id: string }[] }>(
        "/emails",
        {},
        token,
      );
      assert.equal(emailsList.status, 200);
      assert.equal(emailsList.body.data?.items.length, 1);

      const readEmail = await request<{ isRead: boolean }>(
        `/emails/${createdEmailId}/read`,
        { method: "PATCH" },
        token,
      );
      assert.equal(readEmail.status, 200);
      assert.equal(readEmail.body.data?.isRead, true);

      const delEmail = await request(
        `/emails/${createdEmailId}`,
        { method: "DELETE" },
        token,
      );
      assert.equal(delEmail.status, 200);

      const notifs = await request<{ id: string }[]>(
        "/notifications",
        {},
        token,
      );
      assert.equal(notifs.status, 200);
      assert.ok((notifs.body.data?.length ?? 0) >= 1);

      const readOne = await request<{ isRead: boolean }>(
        `/notifications/${notifs.body.data![0].id}/read`,
        { method: "PATCH" },
        token,
      );
      assert.equal(readOne.status, 200);
      assert.equal(readOne.body.data?.isRead, true);

      const notifRes = await request<{ updated: boolean }>(
        "/notifications/read-all",
        { method: "POST" },
        token,
      );
      assert.equal(notifRes.status, 200);

      const delApp = await request(
        `/applications/${createdAppId}`,
        { method: "DELETE" },
        token,
      );
      assert.equal(delApp.status, 200);

      const delSkill = await request(
        `/profile/skills/${createdSkillId}`,
        { method: "DELETE" },
        token,
      );
      assert.equal(delSkill.status, 200);

      const delResume = await request(
        `/profile/resumes/${createdResumeId}`,
        { method: "DELETE" },
        token,
      );
      assert.equal(delResume.status, 200);
    },
  );

  await t.test("POST /api/auth/logout revokes JWT tokenVersion", async () => {
    const logoutRes = await request("/auth/logout", { method: "POST" }, token);
    assert.equal(logoutRes.status, 200);

    const afterLogout = await request("/auth/me", {}, token);
    assert.equal(afterLogout.status, 401);
  });
});
