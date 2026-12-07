import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { ApplicationStatus, WorkMode } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import {
  generateRecommendationsForUser,
  scoreJobRecommendation,
} from "../src/services/recommendations/recommendation.service";

test("AI Job Recommendation Engine: scoring, categories, duplicate prevention, save/dismiss/click stats, and exclusions", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `recs-${Date.now()}@jobpilot.ai`;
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
    };
    return { status: res.status, body };
  }

  t.after(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Recommendation scorer computes weighted score, category, explanation, and missing skills", () => {
    const scored = scoreJobRecommendation({
      title: "Full Stack Developer (Next.js / Node.js)",
      companyName: "Linear",
      location: "Remote Worldwide",
      workMode: WorkMode.REMOTE,
      skills: ["React", "Next.js", "Node.js", "PostgreSQL", "GraphQL"],
      experienceMinYears: 1.5,
      salaryMin: 600000,
      salaryMax: 900000,
      source: "Ashby",
      postedAt: new Date(),
      userSkills: ["React", "Next.js", "Node.js", "PostgreSQL"],
      preferredRoles: ["Full Stack Developer", "Next.js Developer"],
      preferredLocations: ["Surat", "Remote"],
      userExperienceYears: 1.5,
      targetSalaryMin: 400000,
      activityCompanies: new Set(["linear"]),
      activityRoles: ["Full Stack Developer"],
    });

    assert.ok(scored.score >= 85);
    assert.equal(scored.category, "EXCELLENT_OPPORTUNITY");
    assert.ok(scored.matchedSkills.includes("React"));
    assert.ok(scored.missingSkills.includes("GraphQL"));
    assert.match(scored.explanation, /Recommended/);
  });

  await t.test("Generates recommendations, excludes expired/applied, prevents duplicates, and tracks click/save/dismiss/stats", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Satish Recs Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const company = await prisma.company.upsert({
      where: { name: "RecsTech" },
      update: {},
      create: { name: "RecsTech" },
    });

    const activeJob = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        title: "Next.js Developer",
        location: "Remote India",
        workMode: WorkMode.REMOTE,
        skills: ["React", "Next.js", "Node.js", "PostgreSQL"],
        experienceMinYears: 1.5,
        source: "Lever",
        postedAt: new Date(),
      },
    });

    const expiredJob = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        title: "Expired React Role",
        location: "Surat",
        workMode: WorkMode.ONSITE,
        isExpired: true,
        postedAt: new Date(),
      },
    });

    const appliedJob = await prisma.job.create({
      data: {
        userId,
        companyId: company.id,
        title: "Already Applied Role",
        location: "Surat",
        workMode: WorkMode.ONSITE,
        postedAt: new Date(),
      },
    });

    await prisma.application.create({
      data: {
        userId,
        jobId: appliedJob.id,
        status: ApplicationStatus.APPLIED,
        submissionConfirmed: true,
      },
    });

    const gen1 = await generateRecommendationsForUser(userId);
    assert.equal(gen1.generated, 1);

    // Second run must update, never duplicate
    const gen2 = await generateRecommendationsForUser(userId);
    assert.equal(gen2.generated, 0);
    assert.equal(gen2.updated, 1);

    const listRes = await request<{
      items: Array<{ id: string; jobId: string }>;
      total: number;
    }>("/recommendations");
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data?.total, 1);
    const recId = listRes.body.data!.items[0].id;
    assert.equal(listRes.body.data!.items[0].jobId, activeJob.id);
    assert.notEqual(listRes.body.data!.items[0].jobId, expiredJob.id);
    assert.notEqual(listRes.body.data!.items[0].jobId, appliedJob.id);

    const topRes = await request<{ items: Array<{ id: string }> }>(
      "/recommendations/top"
    );
    assert.equal(topRes.status, 200);
    assert.equal(topRes.body.data?.items.length, 1);

    // Click tracking
    const detailRes = await request<{ id: string }>(`/recommendations/${recId}`);
    assert.equal(detailRes.status, 200);

    // Save
    const saveRes = await request<{ isSaved: boolean }>(
      `/recommendations/${recId}/save`,
      { method: "POST" }
    );
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.data?.isSaved, true);

    const statsBeforeDismiss = await request<{
      active: number;
      saved: number;
      clicked: number;
    }>("/recommendations/stats");
    assert.equal(statsBeforeDismiss.status, 200);
    assert.equal(statsBeforeDismiss.body.data?.saved, 1);
    assert.equal(statsBeforeDismiss.body.data?.clicked, 1);

    // Dismiss
    const dismissRes = await request<{ isDismissed: boolean }>(
      `/recommendations/${recId}/dismiss`,
      { method: "POST" }
    );
    assert.equal(dismissRes.status, 200);
    assert.equal(dismissRes.body.data?.isDismissed, true);

    const listAfterDismiss = await request<{ total: number }>(
      "/recommendations"
    );
    assert.equal(listAfterDismiss.body.data?.total, 0);
  });
});
