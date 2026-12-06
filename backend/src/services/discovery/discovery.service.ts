import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import {
  DEFAULT_USER_PREFERENCES,
  isPostedWithinLast24Hours,
  scoreDiscoveredJob,
  type UserDiscoveryPreferences,
} from "./matcher";
import {
  fetchAllAuthorizedSources,
  type NormalizedDiscoveredJob,
  type SourceFetchResult,
  type SourceStatus,
} from "./sources";

export interface DiscoveryOptions {
  triggerType?: "MANUAL" | "SCHEDULED";
  customBoards?: { provider: "lever" | "greenhouse"; token: string; name: string }[];
  sourceResultsOverride?: SourceFetchResult[];
}

export interface DiscoverySummary {
  runId: string;
  triggerType: "MANUAL" | "SCHEDULED";
  totalFetched: number;
  newJobsInserted: number;
  duplicatesSkipped: number;
  last24HoursCount: number;
  sourceStatuses: SourceStatus[];
  createdAt: Date;
}

function buildDedupeSignature(title: string, companyName: string): string {
  return `${title.trim().toLowerCase()}::${companyName.trim().toLowerCase()}`;
}

async function getUserPreferences(
  userId: string
): Promise<UserDiscoveryPreferences> {
  const [profile, skills] = await Promise.all([
    prisma.userProfile.findUnique({ where: { userId } }),
    prisma.skill.findMany({ where: { userId } }),
  ]);

  return {
    ...DEFAULT_USER_PREFERENCES,
    ...(profile?.targetRole
      ? {
          roles: Array.from(
            new Set([profile.targetRole, ...DEFAULT_USER_PREFERENCES.roles])
          ),
        }
      : {}),
    ...(skills.length > 0
      ? {
          skills: Array.from(
            new Set([
              ...skills.map((s) => s.name),
              ...DEFAULT_USER_PREFERENCES.skills,
            ])
          ),
        }
      : {}),
    ...(profile?.targetSalaryMin
      ? { expectedSalaryMinInr: profile.targetSalaryMin }
      : {}),
    ...(profile?.targetSalaryMax
      ? { expectedSalaryMaxInr: profile.targetSalaryMax }
      : {}),
  };
}

export async function runJobDiscoveryForUser(
  userId: string,
  options: DiscoveryOptions = {}
): Promise<DiscoverySummary> {
  const triggerType = options.triggerType ?? "MANUAL";
  const preferences = await getUserPreferences(userId);
  const primaryResume = await prisma.resume.findFirst({
    where: { userId, isPrimary: true },
    select: { id: true },
  });

  const sourceResults =
    options.sourceResultsOverride ??
    (await fetchAllAuthorizedSources(options.customBoards));

  const sourceStatuses = sourceResults.map((r) => r.status);
  const candidateJobs: NormalizedDiscoveredJob[] = sourceResults.flatMap(
    (r) => r.jobs
  );

  // Load existing jobs for this user to prevent duplicates across sources and refreshes
  const existingJobs = await prisma.job.findMany({
    where: { userId },
    select: {
      source: true,
      externalId: true,
      sourceUrl: true,
      title: true,
      company: { select: { name: true } },
    },
  });

  const seenExternal = new Set<string>();
  const seenUrls = new Set<string>();
  const seenSignatures = new Set<string>();

  for (const job of existingJobs) {
    if (job.externalId) {
      seenExternal.add(`${job.source}::${job.externalId}`);
    }
    if (job.sourceUrl) {
      seenUrls.add(job.sourceUrl.trim().toLowerCase());
    }
    seenSignatures.add(buildDedupeSignature(job.title, job.company.name));
  }

  let newJobsInserted = 0;
  let duplicatesSkipped = 0;
  let last24HoursCount = 0;

  for (const candidate of candidateJobs) {
    const extKey = `${candidate.source}::${candidate.externalId}`;
    const urlKey = candidate.sourceUrl.trim().toLowerCase();
    const sigKey = buildDedupeSignature(candidate.title, candidate.companyName);

    if (
      seenExternal.has(extKey) ||
      seenUrls.has(urlKey) ||
      seenSignatures.has(sigKey)
    ) {
      duplicatesSkipped += 1;
      continue;
    }

    seenExternal.add(extKey);
    seenUrls.add(urlKey);
    seenSignatures.add(sigKey);

    const match = scoreDiscoveredJob({
      title: candidate.title,
      location: candidate.location,
      workMode: candidate.workMode,
      skills: candidate.skills,
      experienceMinYears: candidate.experienceMinYears ?? null,
      salaryMin: candidate.salaryMin,
      salaryMax: candidate.salaryMax,
      preferences,
    });

    if (isPostedWithinLast24Hours(candidate.postedAt)) {
      last24HoursCount += 1;
    }

    await prisma.$transaction(async (tx) => {
      const company = await tx.company.upsert({
        where: { name: candidate.companyName },
        update: {
          ...(candidate.companyWebsite
            ? { website: candidate.companyWebsite }
            : {}),
        },
        create: {
          name: candidate.companyName,
          website: candidate.companyWebsite,
        },
      });

      const createdJob = await tx.job.create({
        data: {
          userId,
          companyId: company.id,
          externalId: candidate.externalId,
          title: candidate.title,
          location: candidate.location,
          workMode: candidate.workMode,
          employmentType: candidate.employmentType,
          experienceRequired: candidate.experienceRequired,
          experienceMinYears: candidate.experienceMinYears,
          salaryMin: candidate.salaryMin,
          salaryMax: candidate.salaryMax,
          salaryDisplay: candidate.salaryDisplay,
          skills: candidate.skills,
          source: candidate.source,
          sourceUrl: candidate.sourceUrl,
          description: candidate.description,
          status: "NEW",
          postedAt: candidate.postedAt,
        },
      });

      await tx.jobMatch.create({
        data: {
          userId,
          jobId: createdJob.id,
          resumeId: primaryResume?.id,
          matchScore: match.matchScore,
          matchedSkills: match.matchedSkills,
          missingSkills: match.missingSkills,
        },
      });
    });

    newJobsInserted += 1;
  }

  const run = await prisma.$transaction(async (tx) => {
    const savedRun = await tx.discoveryRun.create({
      data: {
        userId,
        triggerType,
        totalFetched: candidateJobs.length,
        newJobsInserted,
        duplicatesSkipped,
        last24HoursCount,
        sourceStatuses: sourceStatuses as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.applicationLog.create({
      data: {
        userId,
        category: "DISCOVERY",
        title: `${triggerType === "MANUAL" ? "Manual" : "Scheduled"} job discovery completed`,
        description: `Inserted ${newJobsInserted} new jobs (${last24HoursCount} posted in last 24h), skipped ${duplicatesSkipped} duplicates.`,
        status: newJobsInserted > 0 ? "ATTENTION" : "COMPLETED",
      },
    });

    if (newJobsInserted > 0) {
      await tx.notification.create({
        data: {
          userId,
          title: `${newJobsInserted} new matching jobs discovered`,
          description:
            last24HoursCount > 0
              ? `${last24HoursCount} posted within the last 24 hours.`
              : `Saved to your Jobs board with duplicates filtered out.`,
          href: "/jobs",
        },
      });
    }

    return savedRun;
  });

  return {
    runId: run.id,
    triggerType,
    totalFetched: run.totalFetched,
    newJobsInserted: run.newJobsInserted,
    duplicatesSkipped: run.duplicatesSkipped,
    last24HoursCount: run.last24HoursCount,
    sourceStatuses,
    createdAt: run.createdAt,
  };
}
