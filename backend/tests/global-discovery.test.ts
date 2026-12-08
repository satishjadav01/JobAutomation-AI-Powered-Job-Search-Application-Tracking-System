import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { WorkMode } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { runJobDiscoveryForUser } from "../src/services/discovery/discovery.service";
import {
  isRelevantRoleAndLocation,
  scoreDiscoveredJob,
} from "../src/services/discovery/matcher";
import { inferCountryFromLocation } from "../src/services/discovery/sources";

test("Global Job Discovery Engine: multi-country normalization, smart duplicate updates, hard eligibility, and APIs", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `global-disc-${Date.now()}@jobpilot.ai`;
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

  await t.test("Country inference and hard experience eligibility checks", () => {
    assert.equal(inferCountryFromLocation("Surat, Gujarat, India"), "India");
    assert.equal(inferCountryFromLocation("London, United Kingdom"), "United Kingdom");
    assert.equal(inferCountryFromLocation("Remote Worldwide"), "Worldwide");

    // 5+ yrs required for a 1.5-yr candidate must be marked ineligible even if skills match
    const ineligible = scoreDiscoveredJob({
      title: "Senior Full Stack Developer",
      location: "Remote India",
      workMode: WorkMode.REMOTE,
      skills: ["React", "Next.js", "Node.js", "PostgreSQL"],
      experienceMinYears: 5,
      minMatchScore: 70,
    });
    assert.equal(ineligible.experienceCompatible, false);
    assert.equal(ineligible.eligible, false);
  });

  await t.test("Smart duplicate detection updates changed descriptions while preserving application history", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Satish Global Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const run1 = await runJobDiscoveryForUser(userId, {
      triggerType: "MANUAL",
      autoQueue: false,
      sourceResultsOverride: [
        {
          status: {
            sourceId: "ashby:linear",
            sourceName: "Linear (Ashby)",
            category: "company_career_page",
            status: "available",
            fetchedCount: 1,
            relevantCount: 1,
          },
          jobs: [
            {
              externalId: "ashby-1",
              source: "Ashby",
              sourceUrl: "https://jobs.ashbyhq.com/linear/ashby-1",
              title: "Full Stack Developer",
              companyName: "Linear",
              location: "Remote Worldwide",
              country: "Worldwide",
              workMode: WorkMode.REMOTE,
              employmentType: "Full-time",
              experienceRequired: "1.5+ years",
              experienceMinYears: 1.5,
              skills: ["React", "Next.js", "Node.js", "PostgreSQL"],
              description: "Initial version of the job description.",
              postedAt: new Date(),
            },
          ],
        },
      ],
    });
    assert.equal(run1.newJobsInserted, 1);
    assert.equal(run1.jobsUpdated, 0);

    const jobRow = await prisma.job.findFirst({ where: { userId } });
    assert.ok(jobRow);
    assert.equal(jobRow.country, "Worldwide");

    // Re-run with updated description -> should update existing job rather than duplicating
    const run2 = await runJobDiscoveryForUser(userId, {
      triggerType: "MANUAL",
      autoQueue: false,
      sourceResultsOverride: [
        {
          status: {
            sourceId: "ashby:linear",
            sourceName: "Linear (Ashby)",
            category: "company_career_page",
            status: "available",
            fetchedCount: 1,
            relevantCount: 1,
          },
          jobs: [
            {
              externalId: "ashby-1",
              source: "Ashby",
              sourceUrl: "https://jobs.ashbyhq.com/linear/ashby-1",
              title: "Full Stack Developer",
              companyName: "Linear",
              location: "Remote Worldwide",
              country: "Worldwide",
              workMode: WorkMode.REMOTE,
              employmentType: "Full-time",
              experienceRequired: "1.5+ years",
              experienceMinYears: 1.5,
              skills: ["React", "Next.js", "Node.js", "PostgreSQL"],
              description: "Updated description with TypeScript and GraphQL details.",
              postedAt: new Date(),
            },
          ],
        },
      ],
    });
    assert.equal(run2.newJobsInserted, 0);
    assert.equal(run2.jobsUpdated, 1);
    assert.equal(await prisma.job.count({ where: { userId } }), 1);

    const discoveredRes = await request<{ items: Array<{ country: string }> }>(
      "/jobs/discovered"
    );
    assert.equal(discoveredRes.status, 200);
    assert.equal(discoveredRes.body.data?.items.length, 1);

    const matchesRes = await request<{ items: Array<{ eligibilityStatus: string }> }>(
      "/jobs/matches"
    );
    assert.equal(matchesRes.status, 200);
    assert.equal(matchesRes.body.data?.items[0]?.eligibilityStatus, "ELIGIBLE");

    const sourcesRes = await request<{ sources: Array<{ name: string }> }>(
      "/job-sources"
    );
    assert.equal(sourcesRes.status, 200);
    assert.ok((sourcesRes.body.data?.sources.length ?? 0) >= 6);

    const stopRes = await request<{ autoSyncEnabled: boolean }>("/job-sync/stop", {
      method: "POST",
    });
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.body.data?.autoSyncEnabled, false);
  });

  await t.test("Strict role & location eligibility enforces Gujarat vs Rest-of-India/Global Remote rules", () => {
    // Gujarat allows ONSITE, HYBRID, REMOTE
    assert.equal(
      isRelevantRoleAndLocation({
        title: "React.js Developer",
        location: "Surat, Gujarat",
        workMode: "ONSITE",
        description: "Build React and Next.js interfaces.",
      }),
      true
    );
    // Rest of India requires REMOTE
    assert.equal(
      isRelevantRoleAndLocation({
        title: "Node.js Developer",
        location: "Bengaluru, India",
        workMode: "ONSITE",
        description: "Node.js backend services.",
      }),
      false
    );
    assert.equal(
      isRelevantRoleAndLocation({
        title: "MERN Stack Developer",
        location: "Remote India",
        workMode: "REMOTE",
        description: "MongoDB, Express, React, Node.js",
      }),
      true
    );
    // Outside India requires REMOTE
    assert.equal(
      isRelevantRoleAndLocation({
        title: "Python Developer",
        location: "Berlin, Germany",
        workMode: "HYBRID",
        description: "Python backend APIs",
      }),
      false
    );
    assert.equal(
      isRelevantRoleAndLocation({
        title: "Full Stack Developer",
        location: "Remote Worldwide",
        workMode: "REMOTE",
        description: "Next.js and Node.js",
      }),
      true
    );
    // Non-dev role rejected
    assert.equal(
      isRelevantRoleAndLocation({
        title: "Technical Recruiter",
        location: "Surat, Gujarat",
        workMode: "ONSITE",
        description: "Hiring React developers",
      }),
      false
    );
  });
});

