import { JobStatus, WorkMode } from "@prisma/client";
import { z } from "zod";

const optionalUrl = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined))
  .pipe(z.string().url("Must be a valid URL").optional());

export const listJobsQuerySchema = z.object({
  q: z.string().trim().optional(),
  role: z.string().trim().optional(),
  skills: z
    .string()
    .trim()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined
    ),
  location: z.string().trim().optional(),
  maxExperience: z.coerce.number().min(0).max(30).optional(),
  minSalary: z.coerce.number().int().nonnegative().optional(),
  minMatch: z.coerce.number().int().min(0).max(100).optional(),
  last24h: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  workMode: z.nativeEnum(WorkMode).optional(),
  status: z.nativeEnum(JobStatus).optional(),
  savedOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createJobSchema = z
  .object({
    title: z.string().trim().min(2, "Job title is required").max(160),
    companyName: z.string().trim().min(1, "Company name is required").max(120),
    companyWebsite: optionalUrl,
    companyIndustry: z.string().trim().max(100).optional(),
    location: z.string().trim().min(1, "Location is required").max(120),
    workMode: z.nativeEnum(WorkMode).default(WorkMode.REMOTE),
    employmentType: z.string().trim().max(60).default("Full-time"),
    experienceRequired: z.string().trim().max(60).optional(),
    experienceMinYears: z.coerce.number().min(0).max(30).optional(),
    salaryMin: z.coerce.number().int().nonnegative().optional(),
    salaryMax: z.coerce.number().int().nonnegative().optional(),
    salaryDisplay: z.string().trim().max(80).optional(),
    skills: z.array(z.string().trim()).optional(),
    source: z.string().trim().max(60).default("Manual"),
    sourceUrl: optionalUrl,
    description: z.string().trim().max(10000).optional(),
    status: z.nativeEnum(JobStatus).default(JobStatus.NEW),
    isSaved: z.boolean().default(false),
    matchScore: z.coerce.number().int().min(0).max(100).optional(),
    matchedSkills: z.array(z.string().trim()).optional(),
    missingSkills: z.array(z.string().trim()).optional(),
  })
  .refine(
    (data) =>
      data.salaryMin === undefined ||
      data.salaryMax === undefined ||
      data.salaryMin <= data.salaryMax,
    {
      message: "salaryMin cannot exceed salaryMax",
      path: ["salaryMin"],
    }
  );

export const updateJobSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    companyName: z.string().trim().min(1).max(120).optional(),
    location: z.string().trim().min(1).max(120).optional(),
    workMode: z.nativeEnum(WorkMode).optional(),
    employmentType: z.string().trim().max(60).optional(),
    experienceRequired: z.string().trim().max(60).nullable().optional(),
    experienceMinYears: z.coerce.number().min(0).max(30).nullable().optional(),
    salaryMin: z.coerce.number().int().nonnegative().nullable().optional(),
    salaryMax: z.coerce.number().int().nonnegative().nullable().optional(),
    salaryDisplay: z.string().trim().max(80).nullable().optional(),
    skills: z.array(z.string().trim()).optional(),
    source: z.string().trim().max(60).optional(),
    sourceUrl: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v))
      .pipe(z.string().url("Must be a valid URL").nullable().optional()),
    description: z.string().trim().max(10000).nullable().optional(),
    status: z.nativeEnum(JobStatus).optional(),
    isSaved: z.boolean().optional(),
    matchScore: z.coerce.number().int().min(0).max(100).optional(),
  })
  .refine(
    (data) =>
      data.salaryMin == null ||
      data.salaryMax == null ||
      data.salaryMin <= data.salaryMax,
    {
      message: "salaryMin cannot exceed salaryMax",
      path: ["salaryMin"],
    }
  );

export const discoverJobsSchema = z.object({
  customBoards: z
    .array(
      z.object({
        provider: z.enum(["lever", "greenhouse"]),
        token: z.string().trim().min(1).max(100),
        name: z.string().trim().min(1).max(100),
      })
    )
    .max(5)
    .optional(),
});

export const scheduleDiscoverySchema = z.object({
  enabled: z.boolean(),
  cron: z.string().trim().min(5).max(60).optional(),
  timezone: z.string().trim().min(2).max(60).optional(),
});
