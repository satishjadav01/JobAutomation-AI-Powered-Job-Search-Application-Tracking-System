import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { scheduleUserDiscovery } from "../queues/job-discovery.queue";
import { generateRecommendationsForUser } from "../services/recommendations/recommendation.service";
import {
  createResumeSchema,
  createSkillSchema,
  updateAutomationSettingsSchema,
  updateProfileSchema,
} from "../schemas/profile.schema";

export const profileRouter = Router();

profileRouter.use(requireAuth);

profileRouter.get("/", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [user, profile, skills, resumes, automationSettings] =
      await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true, fullName: true, createdAt: true },
        }),
        prisma.userProfile.findUnique({ where: { userId } }),
        prisma.skill.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
        }),
        prisma.resume.findMany({
          where: { userId },
          omit: { fileBytes: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        }),
        prisma.automationSetting.findUnique({ where: { userId } }),
      ]);

    res.json({
      success: true,
      data: {
        user,
        profile,
        skills,
        resumes,
        automationSettings,
      },
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.put(
  "/",
  validate({ body: updateProfileSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { fullName, ...profileData } = req.validated!.body as z.infer<
        typeof updateProfileSchema
      >;

      const result = await prisma.$transaction(async (tx) => {
        const user = fullName
          ? await tx.user.update({
              where: { id: userId },
              data: { fullName },
              select: { id: true, email: true, fullName: true },
            })
          : await tx.user.findUnique({
              where: { id: userId },
              select: { id: true, email: true, fullName: true },
            });

        const profile = await tx.userProfile.upsert({
          where: { userId },
          update: profileData,
          create: {
            userId,
            ...profileData,
          },
        });

        return { user, profile };
      });

      void generateRecommendationsForUser(userId).catch(() => undefined);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.post(
  "/skills",
  validate({ body: createSkillSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<typeof createSkillSchema>;

      const skill = await prisma.skill.upsert({
        where: {
          userId_name: {
            userId,
            name: body.name,
          },
        },
        update: {
          category: body.category,
          proficiency: body.proficiency,
          yearsExp: body.yearsExp,
        },
        create: {
          userId,
          ...body,
        },
      });

      void generateRecommendationsForUser(userId).catch(() => undefined);
      res.status(201).json({ success: true, data: skill });
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.delete(
  "/skills/:skillId",
  validate({ params: z.object({ skillId: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { skillId } = req.validated!.params as { skillId: string };

      const existing = await prisma.skill.findFirst({
        where: { id: skillId, userId },
      });
      if (!existing) {
        throw new NotFoundError("Skill not found");
      }

      await prisma.skill.delete({ where: { id: skillId } });
      res.json({ success: true, data: { deletedId: skillId } });
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.get("/resumes", async (req, res, next) => {
  try {
    const resumes = await prisma.resume.findMany({
      where: { userId: req.user!.id },
      omit: { fileBytes: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
    });
    res.json({ success: true, data: resumes });
  } catch (err) {
    next(err);
  }
});

profileRouter.post(
  "/resumes",
  validate({ body: createResumeSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<typeof createResumeSchema>;

      const resume = await prisma.$transaction(async (tx) => {
        if (body.isPrimary) {
          await tx.resume.updateMany({
            where: { userId, isPrimary: true },
            data: { isPrimary: false },
          });
        }

        const created = await tx.resume.create({
          data: {
            userId,
            ...body,
          },
        });

        await tx.applicationLog.create({
          data: {
            userId,
            category: "RESUME",
            title: `Added resume "${body.title}"`,
            description: `Uploaded ${body.fileName}${body.isPrimary ? " as primary resume" : ""}.`,
            status: "COMPLETED",
          },
        });

        return created;
      });

      res.status(201).json({ success: true, data: resume });
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.delete(
  "/resumes/:resumeId",
  validate({ params: z.object({ resumeId: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { resumeId } = req.validated!.params as { resumeId: string };

      const existing = await prisma.resume.findFirst({
        where: { id: resumeId, userId },
      });
      if (!existing) {
        throw new NotFoundError("Resume not found");
      }

      await prisma.resume.delete({ where: { id: resumeId } });
      res.json({ success: true, data: { deletedId: resumeId } });
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.get("/settings", async (req, res, next) => {
  try {
    const settings = await prisma.automationSetting.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id },
    });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
});

profileRouter.put(
  "/settings",
  validate({ body: updateAutomationSettingsSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<
        typeof updateAutomationSettingsSchema
      >;

      const settings = await prisma.automationSetting.upsert({
        where: { userId },
        update: body,
        create: {
          userId,
          ...body,
        },
      });

      if (body.autoDiscoverJobs !== undefined || body.timezone !== undefined) {
        void scheduleUserDiscovery(
          userId,
          settings.autoDiscoverJobs,
          undefined,
          settings.timezone
        ).catch(() => undefined);
      }

      res.json({ success: true, data: settings });
    } catch (err) {
      next(err);
    }
  }
);
