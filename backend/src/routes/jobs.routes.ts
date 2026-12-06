import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  createJobSchema,
  listJobsQuerySchema,
  updateJobSchema,
} from "../schemas/job.schema";

export const jobsRouter = Router();

jobsRouter.use(requireAuth);

jobsRouter.get(
  "/",
  validate({ query: listJobsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { q, workMode, status, savedOnly, limit, offset } = req.validated!
        .query as z.infer<typeof listJobsQuerySchema>;

      const where: Prisma.JobWhereInput = {
        userId,
        ...(workMode ? { workMode } : {}),
        ...(status ? { status } : {}),
        ...(savedOnly ? { isSaved: true } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { location: { contains: q, mode: "insensitive" } },
                { source: { contains: q, mode: "insensitive" } },
                { company: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        prisma.job.findMany({
          where,
          include: {
            company: true,
            jobMatches: {
              where: { userId },
              take: 1,
            },
          },
          orderBy: { postedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.job.count({ where }),
      ]);

      res.json({
        success: true,
        data: {
          items,
          total,
          limit,
          offset,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.get(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const job = await prisma.job.findFirst({
        where: { id, userId },
        include: {
          company: true,
          jobMatches: { where: { userId } },
          applications: { where: { userId } },
        },
      });

      if (!job) {
        throw new NotFoundError("Job not found");
      }

      res.json({ success: true, data: job });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.post(
  "/",
  validate({ body: createJobSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const {
        companyName,
        companyWebsite,
        companyIndustry,
        matchScore,
        matchedSkills,
        missingSkills,
        ...jobFields
      } = req.validated!.body as z.infer<typeof createJobSchema>;

      const job = await prisma.$transaction(async (tx) => {
        const company = await tx.company.upsert({
          where: { name: companyName },
          update: {
            ...(companyWebsite ? { website: companyWebsite } : {}),
            ...(companyIndustry ? { industry: companyIndustry } : {}),
          },
          create: {
            name: companyName,
            website: companyWebsite,
            industry: companyIndustry,
          },
        });

        const created = await tx.job.create({
          data: {
            userId,
            companyId: company.id,
            ...jobFields,
          },
          include: {
            company: true,
          },
        });

        if (matchScore !== undefined) {
          await tx.jobMatch.create({
            data: {
              userId,
              jobId: created.id,
              matchScore,
              matchedSkills: matchedSkills ?? [],
              missingSkills: missingSkills ?? [],
            },
          });
        }

        await tx.applicationLog.create({
          data: {
            userId,
            category: "DISCOVERY",
            title: `Added job: ${created.title} at ${company.name}`,
            description: `${created.location} (${created.workMode}) indexed via ${created.source}.`,
            status: "COMPLETED",
          },
        });

        return tx.job.findUnique({
          where: { id: created.id },
          include: {
            company: true,
            jobMatches: { where: { userId }, take: 1 },
          },
        });
      });

      res.status(201).json({ success: true, data: job });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.patch(
  "/:id",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: updateJobSchema,
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const { companyName, matchScore, ...updates } = req.validated!
        .body as z.infer<typeof updateJobSchema>;

      const existing = await prisma.job.findFirst({
        where: { id, userId },
      });
      if (!existing) {
        throw new NotFoundError("Job not found");
      }

      const updated = await prisma.$transaction(async (tx) => {
        let companyId = existing.companyId;
        if (companyName) {
          const company = await tx.company.upsert({
            where: { name: companyName },
            update: {},
            create: { name: companyName },
          });
          companyId = company.id;
        }

        await tx.job.update({
          where: { id },
          data: {
            companyId,
            ...updates,
          },
        });

        if (matchScore !== undefined) {
          await tx.jobMatch.upsert({
            where: {
              userId_jobId: { userId, jobId: id },
            },
            update: { matchScore },
            create: {
              userId,
              jobId: id,
              matchScore,
            },
          });
        }

        return tx.job.findUnique({
          where: { id },
          include: {
            company: true,
            jobMatches: { where: { userId }, take: 1 },
          },
        });
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.delete(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const existing = await prisma.job.findFirst({
        where: { id, userId },
      });
      if (!existing) {
        throw new NotFoundError("Job not found");
      }

      await prisma.job.delete({ where: { id } });
      res.json({ success: true, data: { deletedId: id } });
    } catch (err) {
      next(err);
    }
  }
);
