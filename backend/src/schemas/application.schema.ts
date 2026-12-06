import { ApplicationStatus } from "@prisma/client";
import { z } from "zod";

export const listApplicationsQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createApplicationSchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required"),
  resumeId: z.string().trim().optional(),
  status: z.nativeEnum(ApplicationStatus).default(ApplicationStatus.PENDING),
  employerResponse: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(4000).optional(),
  appliedAt: z.coerce.date().optional(),
});

export const updateApplicationSchema = z.object({
  resumeId: z.string().trim().nullable().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  employerResponse: z.string().trim().max(300).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});
