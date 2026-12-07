import { WorkMode } from "@prisma/client";
import { z } from "zod";

const optionalUrl = z
  .string()
  .trim()
  .url("Must be a valid URL")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    location: z.string().trim().max(120).nullable().optional(),
    targetRole: z.string().trim().max(120).nullable().optional(),
    experienceYears: z.coerce.number().min(0).max(60).nullable().optional(),
    education: z.string().trim().max(240).nullable().optional(),
    noticePeriod: z.string().trim().max(80).nullable().optional(),
    currentSalary: z.coerce.number().int().nonnegative().nullable().optional(),
    targetSalaryMin: z.coerce.number().int().nonnegative().nullable().optional(),
    targetSalaryMax: z.coerce.number().int().nonnegative().nullable().optional(),
    preferredWorkMode: z.nativeEnum(WorkMode).optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
    linkedinUrl: optionalUrl,
    githubUrl: optionalUrl,
    portfolioUrl: optionalUrl,
  })
  .refine(
    (data) =>
      data.targetSalaryMin == null ||
      data.targetSalaryMax == null ||
      data.targetSalaryMin <= data.targetSalaryMax,
    {
      message: "targetSalaryMin cannot exceed targetSalaryMax",
      path: ["targetSalaryMin"],
    }
  );

export const createSkillSchema = z.object({
  name: z.string().trim().min(1, "Skill name is required").max(80),
  category: z.string().trim().max(60).optional(),
  proficiency: z.coerce.number().int().min(1).max(100).default(80),
  yearsExp: z.coerce.number().int().min(0).max(50).optional(),
});

export const createResumeSchema = z.object({
  title: z.string().trim().min(2).max(120),
  fileName: z.string().trim().min(1).max(200),
  fileUrl: optionalUrl,
  summary: z.string().trim().max(3000).optional(),
  isPrimary: z.boolean().default(false),
});

export const updateAutomationSettingsSchema = z.object({
  autoDiscoverJobs: z.boolean().optional(),
  autoApplyEnabled: z.boolean().optional(),
  autoTailorResume: z.boolean().optional(),
  requireApprovalBeforeApply: z.boolean().optional(),
  dailyApplicationLimit: z.coerce.number().int().min(1).max(100).optional(),
  minMatchScore: z.coerce.number().int().min(0).max(100).optional(),
  preferredLocations: z.array(z.string().trim().min(1).max(80)).optional(),
  preferredCountries: z.array(z.string().trim().min(1).max(80)).optional(),
  preferredRoles: z.array(z.string().trim().min(1).max(100)).optional(),
  employmentTypes: z.array(z.string().trim().min(1).max(50)).optional(),
  postingDateRange: z.enum(["24h", "3d", "7d", "30d"]).optional(),
  allowedSources: z.array(z.string().trim().min(1).max(80)).optional(),
  syncIntervalMinutes: z.coerce.number().int().min(5).max(1440).optional(),
  primaryResumeId: z.string().trim().min(1).nullable().optional(),
  emailNotifications: z.boolean().optional(),
  compactDensity: z.boolean().optional(),
  timezone: z.string().trim().min(2).max(60).optional(),
});
