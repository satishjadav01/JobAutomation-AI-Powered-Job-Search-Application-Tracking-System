import fs from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  analyzeResumeText,
  compareResumeAgainstJob,
  generateCoverLetterAndAnswers,
  getAiProviderStatus,
} from "../services/ai/ai-provider";
import {
  detectResumeFileType,
  extractResumeText,
} from "../services/ai/resume-extractor";
import { resolveResumeAttachment } from "../services/ai/resume-attachment";

export const resumesRouter = Router();

resumesRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
  },
});

const matchJobsSchema = z.object({
  jobIds: z.array(z.string().min(1)).optional(),
});

const generateMaterialsSchema = z.object({
  jobId: z.string().min(1, "jobId is required"),
});

const updateMatchSchema = z.object({
  coverLetter: z.string().trim().min(1).max(15000).optional(),
  commonAnswers: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        answer: z.string().min(1).max(6000),
      })
    )
    .optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

async function matchResumeToUserJobs(
  userId: string,
  resumeId: string,
  jobIds?: string[]
) {
  const resume = await prisma.resume.findFirst({
    where: { id: resumeId, userId },
  });
  if (!resume) {
    throw new NotFoundError("Resume not found");
  }

  const jobs = await prisma.job.findMany({
    where: {
      userId,
      ...(jobIds && jobIds.length > 0 ? { id: { in: jobIds } } : {}),
    },
    include: { company: true },
    orderBy: { postedAt: "desc" },
    take: 30,
  });

  const resumeText = resume.extractedText ?? resume.summary ?? "";
  const resumeSkills = resume.extractedSkills;
  const experienceYears = resume.experienceYears ?? 1.5;

  const savedMatches = [];
  for (const job of jobs) {
    const comparison = await compareResumeAgainstJob({
      resumeText,
      resumeSkills,
      experienceYears,
      jobTitle: job.title,
      companyName: job.company.name,
      jobDescription: job.description ?? "",
      jobSkills: job.skills,
      jobExperienceMinYears: job.experienceMinYears,
    });

    const match = await prisma.jobMatch.upsert({
      where: {
        userId_jobId: {
          userId,
          jobId: job.id,
        },
      },
      update: {
        resumeId: resume.id,
        matchScore: comparison.matchScore,
        matchedSkills: comparison.matchedSkills,
        missingSkills: comparison.missingSkills,
        notes: comparison.notes,
        analysisMode: comparison.analysisMode,
      },
      create: {
        userId,
        jobId: job.id,
        resumeId: resume.id,
        matchScore: comparison.matchScore,
        matchedSkills: comparison.matchedSkills,
        missingSkills: comparison.missingSkills,
        notes: comparison.notes,
        analysisMode: comparison.analysisMode,
      },
      include: {
        job: {
          include: {
            company: true,
            applications: {
              where: { userId },
              select: { id: true, status: true },
              take: 1,
            },
          },
        },
      },
    });

    savedMatches.push(match);
  }

  savedMatches.sort((a, b) => b.matchScore - a.matchScore);
  return savedMatches;
}

resumesRouter.get("/status", async (_req, res) => {
  res.json({
    success: true,
    data: {
      aiProvider: getAiProviderStatus(),
    },
  });
});

resumesRouter.get("/", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const resumes = await prisma.resume.findMany({
      where: { userId },
      omit: { fileBytes: true },
      include: {
        jobMatches: {
          where: { userId },
          include: {
            job: {
              include: {
                company: true,
                applications: {
                  where: { userId },
                  select: { id: true, status: true },
                  take: 1,
                },
              },
            },
          },
          orderBy: { matchScore: "desc" },
        },
      },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
    });

    res.json({
      success: true,
      data: {
        aiProvider: getAiProviderStatus(),
        items: resumes,
      },
    });
  } catch (err) {
    next(err);
  }
});

resumesRouter.get(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const resume = await prisma.resume.findFirst({
        where: { id, userId },
        omit: { fileBytes: true },
        include: {
          jobMatches: {
            where: { userId },
            include: {
              job: {
                include: {
                  company: true,
                  applications: {
                    where: { userId },
                    select: { id: true, status: true },
                    take: 1,
                  },
                },
              },
            },
            orderBy: { matchScore: "desc" },
          },
        },
      });

      if (!resume) {
        throw new NotFoundError("Resume not found");
      }

      res.json({
        success: true,
        data: resume,
      });
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.get(
  "/:id/download",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const resume = await prisma.resume.findFirst({
        where: { id, userId },
        select: {
          id: true,
          fileName: true,
          fileType: true,
          fileBytes: true,
          storagePath: true,
        },
      });
      if (!resume) {
        throw new NotFoundError("Resume not found");
      }

      const attachment = await resolveResumeAttachment(resume);
      if (!attachment) {
        throw new NotFoundError(
          "Resume binary file is unavailable. Re-upload the PDF or DOCX file to persist it."
        );
      }

      const safeFileName = attachment.filename.replace(/["\r\n]/g, "_");
      res.setHeader(
        "Content-Type",
        attachment.contentType ?? "application/octet-stream"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeFileName}"`
      );
      res.send(attachment.content);
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.post(
  "/upload",
  upload.single("file"),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const file = req.file;
      if (!file) {
        throw new BadRequestError("Resume file (PDF or DOCX) is required");
      }

      const fileType = detectResumeFileType(file.originalname, file.mimetype);
      const extractedText = await extractResumeText(file.buffer, fileType);
      const analysis = await analyzeResumeText(extractedText);

      const customTitle =
        typeof req.body?.title === "string" && req.body.title.trim().length >= 2
          ? req.body.title.trim()
          : file.originalname.replace(/\.(pdf|docx)$/i, "");

      const isPrimary =
        req.body?.isPrimary === "true" || req.body?.isPrimary === true;

      const safeFileName = path
        .basename(file.originalname)
        .replace(/[^a-zA-Z0-9._-]/g, "_");
      let storedPath: string | null = null;
      try {
        const userUploadDir = path.resolve(
          __dirname,
          "../../uploads/resumes",
          userId
        );
        await fs.mkdir(userUploadDir, { recursive: true });
        const targetPath = path.join(
          userUploadDir,
          `${Date.now()}-${safeFileName}`
        );
        await fs.writeFile(targetPath, file.buffer);
        storedPath = targetPath;
      } catch {
        // Ephemeral/read-only container disks fall back seamlessly to Neon/PostgreSQL fileBytes
        storedPath = null;
      }

      const createdResume = await prisma.$transaction(async (tx) => {
        if (isPrimary) {
          await tx.resume.updateMany({
            where: { userId, isPrimary: true },
            data: { isPrimary: false },
          });
        }

        const resume = await tx.resume.create({
          data: {
            userId,
            title: customTitle,
            fileName: file.originalname,
            fileType,
            fileSizeBytes: file.size,
            storagePath: storedPath,
            fileBytes: Uint8Array.from(file.buffer),
            summary: analysis.summary,
            extractedText,
            extractedSkills: analysis.extractedSkills,
            experienceYears: analysis.experienceYears,
            experienceLabel: analysis.experienceLabel,
            analysisMode: analysis.analysisMode,
            analyzedAt: new Date(),
            isPrimary,
          },
          omit: { fileBytes: true },
        });

        for (const skillName of analysis.extractedSkills) {
          await tx.skill.upsert({
            where: { userId_name: { userId, name: skillName } },
            update: {},
            create: {
              userId,
              name: skillName,
              category: "Extracted",
              proficiency: 85,
            },
          });
        }

        await tx.applicationLog.create({
          data: {
            userId,
            category: "RESUME",
            title: `Analyzed ${fileType} resume "${customTitle}"`,
            description: `Extracted ${analysis.extractedSkills.length} technical skills and ${analysis.experienceLabel} experience (${analysis.analysisMode}).`,
            status: "COMPLETED",
          },
        });

        return resume;
      });

      const matches = await matchResumeToUserJobs(userId, createdResume.id);

      res.status(201).json({
        success: true,
        data: {
          resume: createdResume,
          matches,
          aiProvider: getAiProviderStatus(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.post(
  "/:id/match",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: matchJobsSchema.optional(),
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const body =
        (req.validated?.body as z.infer<typeof matchJobsSchema> | undefined) ??
        {};

      const matches = await matchResumeToUserJobs(userId, id, body.jobIds);

      res.json({
        success: true,
        data: {
          resumeId: id,
          matches,
          aiProvider: getAiProviderStatus(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.post(
  "/:id/generate-materials",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: generateMaterialsSchema,
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const { jobId } = req.validated!.body as z.infer<
        typeof generateMaterialsSchema
      >;

      const [user, resume, job] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true },
        }),
        prisma.resume.findFirst({
          where: { id, userId },
          omit: { fileBytes: true },
        }),
        prisma.job.findFirst({
          where: { id: jobId, userId },
          include: { company: true },
        }),
      ]);

      if (!resume) throw new NotFoundError("Resume not found");
      if (!job) throw new NotFoundError("Job not found");

      const resumeText = resume.extractedText ?? resume.summary ?? "";
      const resumeSkills = resume.extractedSkills;

      const comparison = await compareResumeAgainstJob({
        resumeText,
        resumeSkills,
        experienceYears: resume.experienceYears ?? 1.5,
        jobTitle: job.title,
        companyName: job.company.name,
        jobDescription: job.description ?? "",
        jobSkills: job.skills,
        jobExperienceMinYears: job.experienceMinYears,
      });

      const materials = await generateCoverLetterAndAnswers({
        candidateName: user?.fullName ?? "Candidate",
        resumeText,
        resumeSkills,
        experienceLabel: resume.experienceLabel ?? "1.5+ years",
        jobTitle: job.title,
        companyName: job.company.name,
        jobLocation: job.location,
        jobDescription: job.description ?? "",
        matchedSkills: comparison.matchedSkills,
        missingSkills: comparison.missingSkills,
      });

      const savedMatch = await prisma.jobMatch.upsert({
        where: {
          userId_jobId: { userId, jobId },
        },
        update: {
          resumeId: resume.id,
          matchScore: comparison.matchScore,
          matchedSkills: comparison.matchedSkills,
          missingSkills: comparison.missingSkills,
          notes: comparison.notes,
          coverLetter: materials.coverLetter,
          commonAnswers:
            materials.commonAnswers as unknown as Prisma.InputJsonValue,
          analysisMode: materials.analysisMode,
        },
        create: {
          userId,
          jobId,
          resumeId: resume.id,
          matchScore: comparison.matchScore,
          matchedSkills: comparison.matchedSkills,
          missingSkills: comparison.missingSkills,
          notes: comparison.notes,
          coverLetter: materials.coverLetter,
          commonAnswers:
            materials.commonAnswers as unknown as Prisma.InputJsonValue,
          analysisMode: materials.analysisMode,
        },
        include: {
          job: {
            include: {
              company: true,
              applications: {
                where: { userId },
                select: { id: true, status: true },
                take: 1,
              },
            },
          },
        },
      });

      res.json({
        success: true,
        data: {
          match: savedMatch,
          aiProvider: getAiProviderStatus(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.patch(
  "/matches/:matchId",
  validate({
    params: z.object({ matchId: z.string().min(1) }),
    body: updateMatchSchema,
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { matchId } = req.validated!.params as { matchId: string };
      const body = req.validated!.body as z.infer<typeof updateMatchSchema>;

      const existing = await prisma.jobMatch.findFirst({
        where: { id: matchId, userId },
      });
      if (!existing) {
        throw new NotFoundError("Job match record not found");
      }

      const updated = await prisma.jobMatch.update({
        where: { id: matchId },
        data: {
          ...(body.coverLetter !== undefined
            ? { coverLetter: body.coverLetter }
            : {}),
          ...(body.commonAnswers !== undefined
            ? {
                commonAnswers:
                  body.commonAnswers as unknown as Prisma.InputJsonValue,
              }
            : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
        },
        include: {
          job: {
            include: {
              company: true,
              applications: {
                where: { userId },
                select: { id: true, status: true },
                take: 1,
              },
            },
          },
        },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

resumesRouter.delete(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const existing = await prisma.resume.findFirst({
        where: { id, userId },
        select: { id: true, storagePath: true },
      });
      if (!existing) {
        throw new NotFoundError("Resume not found");
      }

      await prisma.resume.delete({ where: { id } });
      if (existing.storagePath) {
        await fs.unlink(existing.storagePath).catch(() => undefined);
      }
      res.json({ success: true, data: { deletedId: id } });
    } catch (err) {
      next(err);
    }
  }
);
