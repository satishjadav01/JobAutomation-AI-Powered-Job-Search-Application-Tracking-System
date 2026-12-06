import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  createApplicationSchema,
  listApplicationsQuerySchema,
  updateApplicationSchema,
} from "../schemas/application.schema";

export const applicationsRouter = Router();

applicationsRouter.use(requireAuth);

applicationsRouter.get(
  "/",
  validate({ query: listApplicationsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { q, status, limit, offset } = req.validated!.query as z.infer<
        typeof listApplicationsQuerySchema
      >;

      const where: Prisma.ApplicationWhereInput = {
        userId,
        ...(status ? { status } : {}),
        ...(q
          ? {
              OR: [
                { employerResponse: { contains: q, mode: "insensitive" } },
                { job: { title: { contains: q, mode: "insensitive" } } },
                {
                  job: {
                    company: { name: { contains: q, mode: "insensitive" } },
                  },
                },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        prisma.application.findMany({
          where,
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
            logs: { orderBy: { createdAt: "desc" }, take: 3 },
          },
          orderBy: { appliedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.application.count({ where }),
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

applicationsRouter.get("/stats/summary", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [grouped, responsesCount] = await Promise.all([
      prisma.application.groupBy({
        by: ["status"],
        where: { userId },
        _count: { _all: true },
      }),
      prisma.application.count({
        where: {
          userId,
          OR: [
            { status: { in: ["INTERVIEW", "SUCCESSFUL", "REJECTED"] } },
            { employerResponse: { not: null } },
          ],
        },
      }),
    ]);

    const counts: Record<string, number> = {
      DRAFT: 0,
      PENDING: 0,
      INTERVIEW: 0,
      SUCCESSFUL: 0,
      REJECTED: 0,
    };

    for (const row of grouped) {
      counts[row.status] = row._count._all;
    }

    const totalApplications = Object.values(counts).reduce((a, b) => a + b, 0);

    res.json({
      success: true,
      data: {
        totalApplications,
        successfulApplications: counts.SUCCESSFUL,
        pendingApplications: counts.PENDING,
        interviews: counts.INTERVIEW,
        rejections: counts.REJECTED,
        drafts: counts.DRAFT,
        employerResponses: responsesCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const application = await prisma.application.findFirst({
        where: { id, userId },
        include: {
          job: { include: { company: true } },
          resume: true,
          logs: { orderBy: { createdAt: "desc" } },
          emailMessages: { orderBy: { receivedAt: "desc" } },
        },
      });

      if (!application) {
        throw new NotFoundError("Application not found");
      }

      res.json({ success: true, data: application });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.post(
  "/",
  validate({ body: createApplicationSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<
        typeof createApplicationSchema
      >;

      const job = await prisma.job.findFirst({
        where: { id: body.jobId, userId },
        include: { company: true },
      });
      if (!job) {
        throw new NotFoundError("Referenced job was not found");
      }

      if (body.resumeId) {
        const resume = await prisma.resume.findFirst({
          where: { id: body.resumeId, userId },
          select: { id: true },
        });
        if (!resume) {
          throw new NotFoundError("Referenced resume was not found");
        }
      }

      const application = await prisma.$transaction(async (tx) => {
        const created = await tx.application.create({
          data: {
            userId,
            jobId: body.jobId,
            resumeId: body.resumeId,
            status: body.status,
            employerResponse: body.employerResponse,
            coverLetter: body.coverLetter,
            screeningAnswers:
              body.screeningAnswers as unknown as Prisma.InputJsonValue,
            notes: body.notes,
            appliedAt: body.appliedAt ?? new Date(),
          },
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
          },
        });

        await tx.job.update({
          where: { id: job.id },
          data: { status: "APPLIED" },
        });

        await tx.applicationLog.create({
          data: {
            userId,
            applicationId: created.id,
            category: "APPLICATION",
            title: `Submitted application to ${job.company.name}`,
            description: `${job.title} recorded with status ${body.status}.`,
            status: "COMPLETED",
          },
        });

        return created;
      });

      res.status(201).json({ success: true, data: application });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.patch(
  "/:id",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: updateApplicationSchema,
  }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const body = req.validated!.body as z.infer<
        typeof updateApplicationSchema
      >;

      const existing = await prisma.application.findFirst({
        where: { id, userId },
        include: { job: { include: { company: true } } },
      });
      if (!existing) {
        throw new NotFoundError("Application not found");
      }

      if (body.resumeId) {
        const resume = await prisma.resume.findFirst({
          where: { id: body.resumeId, userId },
          select: { id: true },
        });
        if (!resume) {
          throw new NotFoundError("Referenced resume was not found");
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.application.update({
          where: { id },
          data: body,
          include: {
            job: { include: { company: true } },
            resume: { select: { id: true, title: true, fileName: true } },
          },
        });

        if (body.status && body.status !== existing.status) {
          await tx.applicationLog.create({
            data: {
              userId,
              applicationId: id,
              category:
                body.status === "INTERVIEW" || body.status === "SUCCESSFUL"
                  ? "RESPONSE"
                  : "APPLICATION",
              title: `${existing.job.company.name} status updated to ${body.status}`,
              description:
                body.employerResponse ??
                `Application for ${existing.job.title} moved from ${existing.status} to ${body.status}.`,
              status: body.status === "INTERVIEW" ? "ATTENTION" : "COMPLETED",
            },
          });
        }

        return saved;
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

applicationsRouter.delete(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };

      const existing = await prisma.application.findFirst({
        where: { id, userId },
      });
      if (!existing) {
        throw new NotFoundError("Application not found");
      }

      await prisma.application.delete({ where: { id } });
      res.json({ success: true, data: { deletedId: id } });
    } catch (err) {
      next(err);
    }
  }
);
