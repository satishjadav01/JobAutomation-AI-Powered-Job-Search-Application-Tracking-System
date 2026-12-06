import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { WorkMode } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { runJobDiscoveryForUser } from "../src/services/discovery/discovery.service";
import {
  extractExperience,
  extractInrSalary,
  extractSkills,
  isPostedWithinLast24Hours,
} from "../src/services/discovery/matcher";
import type { SourceFetchResult } from "../src/services/discovery/sources";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

test("Job Search & Job Discovery complete workflow", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `discovery_e2e_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";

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
    await prisma.$disconnect();
  });

  await t.test("Matcher extracts skills, experience, INR LPA, and 24h window", () => {
    const skills = extractSkills(
      "Looking for React, Next.js, Node.js, MongoDB and TypeScript developer"
    );
    assert.ok(skills.includes("React"));
    assert.ok(skills.includes("Next.js"));
    assert.ok(skills.includes("Node.js"));
    assert.ok(skills.includes("MongoDB"));

    const exp = extractExperience("Minimum 1.5+ years of experience required");
    assert.equal(exp.minYears, 1.5);

    const sal = extractInrSalary("Compensation: ₹3–4 LPA based on skills");
    assert.equal(sal.minInr, 300000);
    assert.equal(sal.maxInr, 400000);
    assert.equal(sal.display, "₹3–4 LPA");

    assert.equal(
      isPostedWithinLast24Hours(new Date(Date.now() - 2 * 60 * 60 * 1000)),
      true
    );
    assert.equal(
      isPostedWithinLast24Hours(new Date(Date.now() - 48 * 60 * 60 * 1000)),
      false
    );
  });

  await t.test("Register user and verify discovery status + unavailable integrations", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Surat Frontend Dev",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const status = await request<{
      sources: { sourceId: string; status: string; reason?: string }[];
      scheduler: { available: boolean; status: string };
    }>("/jobs/discovery/status");
    assert.equal(status.status, 200);
    assert.ok(status.body.data!.sources.length >= 6);

    const adzuna = status.body.data!.sources.find(
      (s) => s.sourceId === "adzuna-in"
    );
    assert.equal(adzuna?.status, "unavailable");
    assert.ok(adzuna?.reason?.includes("ADZUNA_APP_ID"));

    const scheduleRes = await request("/jobs/discovery/schedule", {
      method: "POST",
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(scheduleRes.status, 503);
    assert.equal(scheduleRes.body.error?.code, "SCHEDULER_UNAVAILABLE");
  });

  await t.test("Discovery inserts jobs, detects <24h, prevents duplicates, filters, saves, and applies", async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const threeDaysAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);

    const mockSourceFeed: SourceFetchResult[] = [
      {
        status: {
          sourceId: "lever:test-surat",
          sourceName: "Surat Tech Careers (Lever)",
          category: "company_career_page",
          status: "available",
          fetchedCount: 2,
          relevantCount: 2,
        },
        jobs: [
          {
            externalId: "surat-react-1",
            source: "Lever:SuratTech",
            sourceUrl: "https://jobs.lever.co/surattech/surat-react-1",
            title: "React.js & Next.js Developer",
            companyName: "SuratTech Labs",
            location: "Surat, Gujarat",
            workMode: WorkMode.ONSITE,
            employmentType: "Full-time",
            experienceRequired: "1.5+ years",
            experienceMinYears: 1.5,
            salaryMin: 300000,
            salaryMax: 400000,
            salaryDisplay: "₹3–4 LPA",
            skills: ["React", "Next.js", "TypeScript"],
            description: "Build fast Next.js and React apps in Surat.",
            postedAt: twoHoursAgo,
          },
          {
            externalId: "remote-mern-2",
            source: "Remotive",
            sourceUrl: "https://remotive.com/remote-jobs/mern-2",
            title: "MERN Stack Developer",
            companyName: "CloudIndia",
            location: "Remote India",
            workMode: WorkMode.REMOTE,
            employmentType: "Full-time",
            experienceRequired: "2+ years",
            experienceMinYears: 2,
            salaryMin: 360000,
            salaryMax: 480000,
            salaryDisplay: "₹3.6–4.8 LPA",
            skills: ["React", "Node.js", "MongoDB", "Express"],
            description: "MERN stack remote India role.",
            postedAt: threeDaysAgo,
          },
        ],
      },
      {
        status: {
          sourceId: "adzuna-in",
          sourceName: "Adzuna India Jobs API",
          category: "authorized_keyed_api",
          status: "unavailable",
          fetchedCount: 0,
          relevantCount: 0,
          reason: "Missing ADZUNA_APP_ID and ADZUNA_APP_KEY",
        },
        jobs: [],
      },
    ];

    // First run inserts both jobs and counts 1 within last 24h
    const firstRun = await runJobDiscoveryForUser(userId, {
      triggerType: "MANUAL",
      sourceResultsOverride: mockSourceFeed,
    });
    assert.equal(firstRun.newJobsInserted, 2);
    assert.equal(firstRun.duplicatesSkipped, 0);
    assert.equal(firstRun.last24HoursCount, 1);

    // Second run skips both duplicates
    const secondRun = await runJobDiscoveryForUser(userId, {
      triggerType: "MANUAL",
      sourceResultsOverride: mockSourceFeed,
    });
    assert.equal(secondRun.newJobsInserted, 0);
    assert.equal(secondRun.duplicatesSkipped, 2);

    // Filter by skills, location=Surat, maxExperience=2, minSalary=300000, last24h=true
    const filtered = await request<{
      items: { id: string; title: string; postedWithin24h: boolean; isSaved: boolean }[];
      total: number;
      last24HoursCount: number;
    }>(
      "/jobs?skills=Next.js&location=Surat&maxExperience=2&minSalary=300000&last24h=true"
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data?.total, 1);
    assert.equal(filtered.body.data?.last24HoursCount, 1);
    assert.equal(filtered.body.data?.items[0].postedWithin24h, true);

    const suratJobId = filtered.body.data!.items[0].id;

    // Save Job
    const saved = await request<{ isSaved: boolean }>(`/jobs/${suratJobId}`, {
      method: "PATCH",
      body: JSON.stringify({ isSaved: true }),
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data?.isSaved, true);

    // Apply Now -> prepares in PENDING_APPROVAL until confirmed
    const applied = await request<{ id: string; status: string }>(
      "/applications/prepare",
      {
        method: "POST",
        body: JSON.stringify({
          jobId: suratJobId,
          requestedStatus: "PENDING_APPROVAL",
        }),
      }
    );
    assert.equal(applied.status, 201);
    assert.equal(applied.body.data?.status, "PENDING_APPROVAL");

    const confirmRes = await request<{
      submitted: boolean;
      application: { status: string };
    }>(`/applications/${applied.body.data!.id}/submit`, {
      method: "POST",
      body: JSON.stringify({
        channel: "MANUAL_CONFIRMATION",
        confirmManualApproval: true,
        confirmed: true,
      }),
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.data?.submitted, true);
    assert.equal(confirmRes.body.data?.application.status, "APPLIED");

    const updatedJob = await request<{ status: string }>(`/jobs/${suratJobId}`);
    assert.equal(updatedJob.status, 200);
    assert.equal(updatedJob.body.data?.status, "APPLIED");
  });
});
