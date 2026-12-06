import { ApplicationStatus } from "@prisma/client";
import { z } from "zod";

const optionalId = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const screeningAnswerSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1).max(6000),
});

export const listApplicationsQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const dailyReportQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
});

export const prepareApplicationSchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required"),
  resumeId: optionalId,
  requestedStatus: z
    .enum(["SAVED", "READY_TO_APPLY", "PENDING_APPROVAL"])
    .optional(),
  coverLetter: z.string().trim().max(15000).optional(),
  screeningAnswers: z.array(screeningAnswerSchema).optional(),
  employerResponse: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const createApplicationSchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required"),
  resumeId: optionalId,
  status: z
    .nativeEnum(ApplicationStatus)
    .default(ApplicationStatus.PENDING_APPROVAL),
  submissionConfirmed: z.boolean().optional(),
  employerResponse: z.string().trim().max(300).optional(),
  coverLetter: z.string().trim().max(15000).optional(),
  screeningAnswers: z
    .array(
      z.object({
        id: z.string().optional(),
        question: z.string().min(1),
        answer: z.string().min(1),
      })
    )
    .optional(),
  notes: z.string().trim().max(4000).optional(),
  appliedAt: z.coerce.date().optional(),
});

export const updateApplicationSchema = z.object({
  resumeId: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  recruiterEmail: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v == null || z.string().email().safeParse(v).success, {
      message: "Must be a valid email address",
    }),
  outreachSubject: z.string().trim().max(180).nullable().optional(),
  outreachBody: z.string().trim().max(10000).nullable().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  employerResponse: z.string().trim().max(300).nullable().optional(),
  coverLetter: z.string().trim().max(15000).nullable().optional(),
  screeningAnswers: z.array(screeningAnswerSchema).optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export const sendApplicationEmailSchema = z.object({
  recruiterEmail: z
    .string()
    .trim()
    .email("Enter a valid recruiter email address"),
  subject: z.string().trim().min(3, "Email subject is required").max(180),
  body: z.string().trim().min(10, "Email body is required").max(10000),
  resumeId: optionalId,
});

export const submitApplicationSchema = z.object({
  channel: z.enum([
    "AUTHORIZED_API",
    "PERMITTED_BROWSER",
    "MANUAL_CONFIRMATION",
  ]),
  confirmManualApproval: z.boolean().optional(),
  confirmed: z.boolean().optional(),
  submissionEndpoint: z.string().trim().url().optional(),
  detectedRestriction: z
    .enum(["CAPTCHA", "MFA", "PLATFORM_RESTRICTION"])
    .optional(),
  confirmationNote: z.string().trim().max(300).optional(),
});
