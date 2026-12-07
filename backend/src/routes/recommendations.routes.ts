import { Prisma, WorkMode } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { generateRecommendationsForUser } from "../services/recommendations/recommendation.service";

export const recommendationsRouter = Router();

recommendationsRouter.use(requireAuth);

const listRecsQuerySchema = z.object({
  category: z
    .enum([
      "BEST_MATCH",
      "EXCELLENT_OPPORTUNITY",
      "RECENTLY_DISCOVERED",
      "REMOTE_OPPORTUNITY",
      "RECOMMENDED_STARTUP",
      "HIGH_SALARY",
      "SKILLS_BASED",
    ])
    .optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  workMode: z.nativeEnum(WorkMode).optional(),
  savedOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  includeApplied: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

recommendationsRouter.get(
  "/",
  validate({ query: listRecsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const {
        category,
        minScore,
        workMode,
        savedOnly,
        includeApplied,
        q,
        limit,
        offset,
      } = req.validated!.query as z.infer<typeof listRecsQuerySchema>;

      // Auto-populate recommendations on first visit if none exist yet
      const existingCount = await prisma.jobRecommendation.count({
        where: { userId },
      });
      if (existingCount === 0) {
        await generateRecommendationsForUser(userId);
      }

      const where: Prisma.JobRecommendationWhereInput = {
        userId,
        isDismissed: false,
        ...(category ? { category } : {}),
        ...(minScore !== undefined ? { score: { gte: minScore } } : {}),
        ...(savedOnly ? { isSaved: true } : {}),
        job: {
          isExpired: false,
          ...(workMode ? { workMode } : {}),
          ...(!includeApplied
            ? { applications: { none: { userId } } }
            : {}),
          ...(q
            ? {
                OR: [
                  { title: { contains: q, mode: "insensitive" } },
                  { location: { contains: q, mode: "insensitive" } },
                  { company: { name: { contains: q, mode: "insensitive" } } },
                ],
              }
            : {}),
        },
      };

      const [items, total] = await Promise.all([
        prisma.jobRecommendation.findMany({
          where,
          include: {
            job: {
              omit: { description: true },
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
          orderBy: [{ score: "desc" }, { createdAt: "desc" }],
          take: limit,
          skip: offset,
        }),
        prisma.jobRecommendation.count({ where }),
      ]);

      res.json({
        success: true,
        data: { items, total, limit, offset },
      });
    } catch (err) {
      next(err);
    }
  }
);

recommendationsRouter.get("/top", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const items = await prisma.jobRecommendation.findMany({
      where: {
        userId,
        isDismissed: false,
        job: { isExpired: false, applications: { none: { userId } } },
      },
      include: {
        job: {
          omit: { description: true },
          include: { company: true },
        },
      },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      take: 10,
    });

    res.json({ success: true, data: { items } });
  } catch (err) {
    next(err);
  }
});

recommendationsRouter.get("/stats", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [active, saved, dismissed, clicked, applied, grouped] =
      await Promise.all([
        prisma.jobRecommendation.count({
          where: { userId, isDismissed: false, job: { isExpired: false } },
        }),
        prisma.jobRecommendation.count({
          where: { userId, isSaved: true, isDismissed: false },
        }),
        prisma.jobRecommendation.count({
          where: { userId, isDismissed: true },
        }),
        prisma.jobRecommendation.count({
          where: { userId, clickedAt: { not: null } },
        }),
        prisma.jobRecommendation.count({
          where: {
            userId,
            OR: [
              { appliedAt: { not: null } },
              { job: { applications: { some: { userId } } } },
            ],
          },
        }),
        prisma.jobRecommendation.groupBy({
          by: ["category"],
          where: { userId, isDismissed: false, job: { isExpired: false } },
          _count: { _all: true },
        }),
      ]);

    const byCategory: Record<string, number> = {};
    for (const row of grouped) byCategory[row.category] = row._count._all;

    res.json({
      success: true,
      data: {
        active,
        saved,
        dismissed,
        clicked,
        appliedConversions: applied,
        byCategory,
      },
    });
  } catch (err) {
    next(err);
  }
});

recommendationsRouter.post("/refresh", async (req, res, next) => {
  try {
    const result = await generateRecommendationsForUser(req.user!.id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

recommendationsRouter.get(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.jobRecommendation.findFirst({
        where: { id, userId },
        include: { job: { include: { company: true } } },
      });
      if (!existing) throw new NotFoundError("Recommendation not found");

      if (!existing.clickedAt) {
        await prisma.jobRecommendation.update({
          where: { id },
          data: { clickedAt: new Date() },
        });
      }

      res.json({ success: true, data: existing });
    } catch (err) {
      next(err);
    }
  }
);

recommendationsRouter.post(
  "/:id/save",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.jobRecommendation.findFirst({
        where: { id, userId },
      });
      if (!existing) throw new NotFoundError("Recommendation not found");

      const updated = await prisma.$transaction(async (tx) => {
        const rec = await tx.jobRecommendation.update({
          where: { id },
          data: { isSaved: true, clickedAt: existing.clickedAt ?? new Date() },
        });
        await tx.job.update({
          where: { id: existing.jobId },
          data: { isSaved: true },
        });
        return rec;
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

recommendationsRouter.post(
  "/:id/dismiss",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.jobRecommendation.findFirst({
        where: { id, userId },
      });
      if (!existing) throw new NotFoundError("Recommendation not found");

      const updated = await prisma.jobRecommendation.update({
        where: { id },
        data: { isDismissed: true },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);
