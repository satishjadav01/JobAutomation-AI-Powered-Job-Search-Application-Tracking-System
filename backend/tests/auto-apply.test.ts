import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { ApplicationStatus, WorkMode } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import {
  executeAutoApplyForJob,
  setPortalFetchForTests,
} from "../src/services/applications/portal-submitter";
import { runJobDiscoveryForUser } from "../src/services/discovery/discovery.service";

test("Fully Automatic Application Submission, Portal Handlers, Duplicate Prevention, and Safety Gates", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `autoapply-${Date.now()}@jobpilot.ai`;
  const password = "TestPassword123!";
  let userId = "";
  let token = "";

  async function request<T>(path: string, init: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as {
      success: boolean;
      data?: T;
      error?: { code: string; message: string };
    };
    return { status: res.status, body };
  }

  t.after(async () => {
    setPortalFetchForTests(null);
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Register user, populate verified profile, and toggle /api/automation/start & settings", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Satish AutoApply Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const profRes = await request("/profile", {
      method: "PUT",
      body: JSON.stringify({
        phone: "+91-9876543210",
        location: "Surat, Gujarat",
        targetRole: "Full Stack Developer",
        experienceYears: 1.5,
        education: "B.Tech Computer Engineering",
        noticePeriod: "Immediate",
        linkedinUrl: "https://linkedin.com/in/satish-test",
        githubUrl: "https://github.com/satish-test",
      }),
    });
    assert.equal(profRes.status, 200);

    await prisma.resume.create({
      data: {
        userId,
        title: "MERN Resume",
        fileName: "Satish_Resume.pdf",
        fileType: "PDF",
        fileBytes: Buffer.from("%PDF-1.4\n%AutoApplyResume\n"),
        extractedText:
          "React.js, Next.js, Node.js, PostgreSQL, MongoDB, 1.5+ years experience.",
        extractedSkills: ["React", "Next.js", "Node.js", "PostgreSQL", "MongoDB"],
        experienceYears: 1.5,
        isPrimary: true,
      },
    });

    const startRes = await request<{
      settings: { autoDiscoverJobs: boolean; autoApplyEnabled: boolean; minMatchScore: number };
    }>("/automation/start", {
      method: "POST",
      body: JSON.stringify({ autoApplyEnabled: true, runImmediateSync: false }),
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.body.data?.settings.autoDiscoverJobs, true);
    assert.equal(startRes.body.data?.settings.autoApplyEnabled, true);

    const getRes = await request<{
      settings: { minMatchScore: number; autoApplyEnabled: boolean };
    }>("/automation/settings");
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data?.settings.autoApplyEnabled, true);
    assert.equal(getRes.body.data?.settings.minMatchScore, 75);
  });

  await t.test("Greenhouse portal auto-submit fills verified profile + resume and records confirmationRef", async () => {
    const company = await prisma.company.upsert({
      where: { name: "Acme Greenhouse" },
      update: {},
      create: { name: "Acme Greenhouse" },
    });

    const ghJob = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        externalId: "gh-101",
        title: "Full Stack Developer",
        location: "Remote India",
        workMode: WorkMode.REMOTE,
        skills: ["React", "Next.js", "Node.js", "PostgreSQL"],
        source: "Greenhouse",
        sourceUrl: "https://boards.greenhouse.io/acme/jobs/101",
        postedAt: new Date(),
      },
    });

    let postCalls = 0;
    setPortalFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.includes("questions=true")) {
        return new Response(
          JSON.stringify({
            questions: [
              {
                label: "LinkedIn Profile",
                required: true,
                fields: [{ name: "question_linkedin", type: "input_text" }],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (init?.method === "POST") {
        postCalls += 1;
        return new Response(
          JSON.stringify({ confirmation_id: "GH-CONF-9988" }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const result = await executeAutoApplyForJob({
      userId,
      jobId: ghJob.id,
      matchScore: 92,
      matchedSkills: ["React", "Next.js", "Node.js"],
      missingSkills: [],
    });

    assert.equal(result.submitted, true);
    assert.equal(result.status, ApplicationStatus.APPLIED);
    assert.equal(result.confirmationRef, "GH-CONF-9988");
    assert.equal(postCalls, 1);

    // Duplicate prevention: second attempt on same jobId or normalized URL must skip without calling fetch
    const dupSameJob = await executeAutoApplyForJob({
      userId,
      jobId: ghJob.id,
      matchScore: 92,
      matchedSkills: ["React"],
      missingSkills: [],
    });
    assert.equal(postCalls, 1);
    assert.match(dupSameJob.reason, /Skipped duplicate/);

    const ghJobNormalizedDup = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        externalId: "gh-101-dup",
        title: "Full Stack Engineer Variant",
        location: "Remote India",
        workMode: WorkMode.REMOTE,
        source: "Custom",
        sourceUrl: "https://boards.greenhouse.io/acme/jobs/101/",
        postedAt: new Date(),
      },
    });
    const dupUrlRes = await executeAutoApplyForJob({
      userId,
      jobId: ghJobNormalizedDup.id,
      matchScore: 88,
      matchedSkills: ["React"],
      missingSkills: [],
    });
    assert.equal(postCalls, 1);
    assert.match(dupUrlRes.reason, /Skipped duplicate/);
  });

  await t.test("CAPTCHA / anti-bot portal stops safely as NEEDS_ATTENTION and creates Notification", async () => {
    const company = await prisma.company.upsert({
      where: { name: "CaptchaProtected Corp" },
      update: {},
      create: { name: "CaptchaProtected Corp" },
    });

    const gatedJob = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        externalId: "gated-202",
        title: "Next.js Developer",
        location: "Surat, Gujarat",
        workMode: WorkMode.ONSITE,
        source: "CareerPage",
        sourceUrl: "https://careers.captchaprotected.example/apply/202",
        postedAt: new Date(),
      },
    });

    setPortalFetchForTests(async () => {
      return new Response(
        "<html><body>Please complete reCAPTCHA to verify you are human</body></html>",
        { status: 200, headers: { "Content-Type": "text/html" } }
      );
    });

    const result = await executeAutoApplyForJob({
      userId,
      jobId: gatedJob.id,
      matchScore: 85,
      matchedSkills: ["Next.js"],
      missingSkills: [],
    });

    assert.equal(result.submitted, false);
    assert.equal(result.needsAttention, true);
    assert.equal(result.status, ApplicationStatus.NEEDS_ATTENTION);
    assert.match(result.reason, /CAPTCHA/i);

    const notif = await prisma.notification.findFirst({
      where: { userId, href: `/applications/${result.applicationId}` },
    });
    assert.ok(notif);
  });

  await t.test("Low match jobs (< 75%) are never auto-applied during discovery", async () => {
    const summary = await runJobDiscoveryForUser(userId, {
      triggerType: "MANUAL",
      autoQueue: true,
      sourceResultsOverride: [
        {
          sourceId: "mock",
          sourceName: "MockFeed",
          category: "API",
          status: "available",
          fetchedCount: 1,
          jobs: [
            {
              externalId: "low-match-1",
              source: "MockFeed",
              sourceUrl: "https://boards.greenhouse.io/lowmatch/jobs/999",
              title: "Junior Software Engineer",
              companyName: "LowMatch Co",
              location: "Delhi, India",
              workMode: WorkMode.ONSITE,
              employmentType: "Full-time",
              experienceRequired: "5+ years",
              experienceMinYears: 5,
              skills: ["Java", "Spring Boot"],
              description: "Enterprise Java backend role.",
              postedAt: new Date(),
            },
          ],
        },
      ],
    });

    assert.equal(summary.autoSubmittedCount, 0);
  });
});
