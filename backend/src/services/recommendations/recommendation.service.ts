import { WorkMode } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { DEFAULT_USER_PREFERENCES } from "../discovery/matcher";

export type RecommendationCategory =
  | "BEST_MATCH"
  | "EXCELLENT_OPPORTUNITY"
  | "RECENTLY_DISCOVERED"
  | "REMOTE_OPPORTUNITY"
  | "RECOMMENDED_STARTUP"
  | "HIGH_SALARY"
  | "SKILLS_BASED";

export interface RecommendationScoreInput {
  title: string;
  companyName: string;
  location: string;
  workMode: WorkMode;
  skills: string[];
  experienceMinYears: number | null;
  salaryMin: number | null;
  salaryMax: number | null;
  source: string;
  postedAt: Date;
  userSkills: string[];
  preferredRoles: string[];
  preferredLocations: string[];
  userExperienceYears: number;
  targetSalaryMin: number;
  activityCompanies: Set<string>;
  activityRoles: string[];
}

export interface RecommendationScoreResult {
  score: number;
  category: RecommendationCategory;
  matchedSkills: string[];
  missingSkills: string[];
  explanation: string;
}

const STARTUP_INDICATORS = ["lever", "ashby", "wellfound", "y combinator", "linear", "vercel", "fampay", "cred", "meesho", "razorpay"];

export function scoreJobRecommendation(
  input: RecommendationScoreInput
): RecommendationScoreResult {
  const titleLower = input.title.toLowerCase();
  const locLower = input.location.toLowerCase();
  const jobSkillsLower = new Set(input.skills.map((s) => s.toLowerCase()));

  const matchedSkills = input.userSkills.filter((s) =>
    jobSkillsLower.has(s.toLowerCase())
  );
  const missingSkills = input.skills.filter(
    (s) => !input.userSkills.some((u) => u.toLowerCase() === s.toLowerCase())
  );

  // 1. Required skills (30%) & Preferred skills (10%)
  const skillRatio =
    input.skills.length > 0
      ? Math.min(1, matchedSkills.length / Math.max(1, Math.min(4, input.skills.length)))
      : 0.55;
  const requiredSkillsPts = Math.round(30 * skillRatio);
  const preferredSkillsPts =
    matchedSkills.length >= 3 ? 10 : matchedSkills.length >= 1 ? 6 : 2;

  // 2. Experience compatibility (20%)
  let experiencePts = 16;
  if (input.experienceMinYears !== null) {
    if (input.experienceMinYears <= input.userExperienceYears + 0.5) {
      experiencePts = 20;
    } else if (input.experienceMinYears <= input.userExperienceYears + 1.5) {
      experiencePts = 12;
    } else {
      experiencePts = 2;
    }
  }

  // 3. Job title relevance (15%)
  const roleMatches = input.preferredRoles.some((r) => {
    const firstWord = r.toLowerCase().split(/[\s./]+/)[0];
    return firstWord && titleLower.includes(firstWord);
  });
  const titlePts = roleMatches
    ? 15
    : /react|next|node|mern|full[- ]?stack|frontend|software/i.test(titleLower)
      ? 12
      : 5;

  // 4. Location & work mode (10%)
  const locationMatches =
    input.workMode === WorkMode.REMOTE ||
    input.preferredLocations.some((l) => locLower.includes(l.toLowerCase()));
  const locationPts = locationMatches ? 10 : locLower.includes("india") ? 8 : 4;

  // 5. Salary compatibility (10%)
  let salaryPts = 6;
  if (input.salaryMax !== null) {
    salaryPts = input.salaryMax >= input.targetSalaryMin ? 10 : 4;
  }

  // 6. User preferences & activity (5%)
  const companyBoost = input.activityCompanies.has(
    input.companyName.toLowerCase()
  )
    ? 3
    : 0;
  const roleBoost = input.activityRoles.some((r) =>
    titleLower.includes(r.toLowerCase().split(" ")[0])
  )
    ? 2
    : 1;
  const activityPts = Math.min(5, companyBoost + roleBoost);

  const score = Math.max(
    25,
    Math.min(
      99,
      requiredSkillsPts +
        experiencePts +
        titlePts +
        locationPts +
        salaryPts +
        preferredSkillsPts +
        activityPts
    )
  );

  // Determine primary category
  const hoursOld = (Date.now() - input.postedAt.getTime()) / (1000 * 60 * 60);
  const isStartup = STARTUP_INDICATORS.some(
    (s) =>
      input.source.toLowerCase().includes(s) ||
      input.companyName.toLowerCase().includes(s)
  );
  const isHighSalary =
    (input.salaryMax !== null && input.salaryMax >= Math.max(600000, input.targetSalaryMin)) ||
    (input.salaryMin !== null && input.salaryMin >= 600000);

  let category: RecommendationCategory = "BEST_MATCH";
  if (score >= 85) category = "EXCELLENT_OPPORTUNITY";
  else if (isHighSalary) category = "HIGH_SALARY";
  else if (input.workMode === WorkMode.REMOTE) category = "REMOTE_OPPORTUNITY";
  else if (isStartup) category = "RECOMMENDED_STARTUP";
  else if (hoursOld <= 48) category = "RECENTLY_DISCOVERED";
  else if (matchedSkills.length >= 2) category = "SKILLS_BASED";

  const explanationParts = [
    matchedSkills.length > 0
      ? `Matches ${matchedSkills.slice(0, 4).join(", ")}`
      : "General software role fit",
    input.workMode === WorkMode.REMOTE
      ? "remote-friendly"
      : input.location,
    input.experienceMinYears !== null
      ? `${input.experienceMinYears}+ yrs req`
      : "flexible experience",
  ];

  return {
    score,
    category,
    matchedSkills,
    missingSkills: missingSkills.slice(0, 6),
    explanation: `Recommended (${score}%): ${explanationParts.join(" · ")}.`,
  };
}

export async function generateRecommendationsForUser(userId: string): Promise<{
  generated: number;
  updated: number;
}> {
  const [profile, skills, primaryResume, settings, jobs, existingRecs, appliedJobs, savedJobs] =
    await Promise.all([
      prisma.userProfile.findUnique({ where: { userId } }),
      prisma.skill.findMany({ where: { userId }, select: { name: true } }),
      prisma.resume.findFirst({
        where: { userId },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        select: { id: true, extractedSkills: true, experienceYears: true },
      }),
      prisma.automationSetting.findUnique({ where: { userId } }),
      prisma.job.findMany({
        where: { userId, isExpired: false },
        include: {
          company: { select: { name: true } },
          applications: { where: { userId }, select: { id: true }, take: 1 },
        },
        orderBy: { postedAt: "desc" },
        take: 150,
      }),
      prisma.jobRecommendation.findMany({
        where: { userId },
        select: { id: true, jobId: true },
      }),
      prisma.application.findMany({
        where: { userId },
        select: { companyName: true, jobTitle: true },
        take: 30,
      }),
      prisma.job.findMany({
        where: { userId, isSaved: true },
        select: { title: true, company: { select: { name: true } } },
        take: 20,
      }),
    ]);

  const userSkills = Array.from(
    new Set([
      ...skills.map((s) => s.name),
      ...(primaryResume?.extractedSkills ?? []),
      ...DEFAULT_USER_PREFERENCES.skills,
    ])
  );
  const preferredRoles =
    settings?.preferredRoles && settings.preferredRoles.length > 0
      ? settings.preferredRoles
      : DEFAULT_USER_PREFERENCES.roles;
  const preferredLocations =
    settings?.preferredLocations && settings.preferredLocations.length > 0
      ? settings.preferredLocations
      : DEFAULT_USER_PREFERENCES.locations;
  const userExperienceYears =
    primaryResume?.experienceYears ?? profile?.experienceYears ?? 1.5;
  const targetSalaryMin = profile?.targetSalaryMin ?? 300000;

  const activityCompanies = new Set<string>(
    [
      ...appliedJobs.map((a) => a.companyName?.toLowerCase()),
      ...savedJobs.map((j) => j.company.name.toLowerCase()),
    ].filter((v): v is string => Boolean(v))
  );
  const activityRoles = [
    ...appliedJobs.map((a) => a.jobTitle).filter((v): v is string => Boolean(v)),
    ...savedJobs.map((j) => j.title),
  ];

  const existingByJobId = new Map(existingRecs.map((r) => [r.jobId, r.id]));
  let generated = 0;
  let updated = 0;

  for (const job of jobs) {
    // Exclude already-applied jobs from new recommendations
    if (job.applications.length > 0) continue;

    const scored = scoreJobRecommendation({
      title: job.title,
      companyName: job.company.name,
      location: job.location,
      workMode: job.workMode,
      skills: job.skills,
      experienceMinYears: job.experienceMinYears,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      source: job.source,
      postedAt: job.postedAt,
      userSkills,
      preferredRoles,
      preferredLocations,
      userExperienceYears,
      targetSalaryMin,
      activityCompanies,
      activityRoles,
    });

    const isExisting = existingByJobId.has(job.id);
    await prisma.jobRecommendation.upsert({
      where: { userId_jobId: { userId, jobId: job.id } },
      update: {
        resumeId: primaryResume?.id ?? null,
        score: scored.score,
        category: scored.category,
        explanation: scored.explanation,
        matchedSkills: scored.matchedSkills,
        missingSkills: scored.missingSkills,
      },
      create: {
        userId,
        jobId: job.id,
        resumeId: primaryResume?.id ?? null,
        score: scored.score,
        category: scored.category,
        explanation: scored.explanation,
        matchedSkills: scored.matchedSkills,
        missingSkills: scored.missingSkills,
      },
    });

    if (isExisting) updated += 1;
    else generated += 1;
  }

  return { generated, updated };
}
