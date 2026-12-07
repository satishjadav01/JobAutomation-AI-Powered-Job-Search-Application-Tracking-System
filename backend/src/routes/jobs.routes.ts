import { Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { AppError, NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  getSchedulerStatus,
  scheduleUserDiscovery,
} from "../queues/job-discovery.queue";
import {
  createJobSchema,
  discoverJobsSchema,
  listJobsQuerySchema,
  scheduleDiscoverySchema,
  updateJobSchema,
} from "../schemas/job.schema";
import { runJobDiscoveryForUser } from "../services/discovery/discovery.service";
import {
  classifyMatchScore,
  DEFAULT_USER_PREFERENCES,
  isPostedWithinLast24Hours,
} from "../services/discovery/matcher";
import type { SourceStatus } from "../services/discovery/sources";

export const jobsRouter = Router();

jobsRouter.use(requireAuth);

jobsRouter.post(
  "/sync",
  validate({ body: discoverJobsSchema.optional() }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body =
        (req.validated?.body as z.infer<typeof discoverJobsSchema> | undefined) ??
        {};
      const [summary, scheduler] = await Promise.all([
        runJobDiscoveryForUser(userId, {
          triggerType: "MANUAL",
          customBoards: body.customBoards,
        }),
        getSchedulerStatus(),
      ]);
      res.json({ success: true, data: { ...summary, scheduler } });
    } catch (err) {
      next(err);
    }
  }
);

function buildDefaultSourceStatuses(): SourceStatus[] {
  return [
    {
      sourceId: "lever:meesho",
      sourceName: "Meesho Careers (Lever)",
      category: "company_career_page",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "lever:cred",
      sourceName: "CRED Careers (Lever)",
      category: "company_career_page",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "lever:fampay",
      sourceName: "FamPay Careers (Lever)",
      category: "company_career_page",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "greenhouse:razorpaysoftwareprivatelimited",
      sourceName: "Razorpay Careers (Greenhouse)",
      category: "company_career_page",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "remotive",
      sourceName: "Remotive Public Jobs API",
      category: "public_job_api",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "arbeitnow",
      sourceName: "Arbeitnow Public Job Board API",
      category: "public_job_api",
      status: "available",
      fetchedCount: 0,
      relevantCount: 0,
    },
    {
      sourceId: "adzuna-in",
      sourceName: "Adzuna India Jobs API (Surat & India)",
      category: "authorized_keyed_api",
      status:
        env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY ? "available" : "unavailable",
      fetchedCount: 0,
      relevantCount: 0,
      ...(env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY
        ? {}
        : {
            reason:
              "Missing ADZUNA_APP_ID and ADZUNA_APP_KEY in backend/.env (no fake jobs generated).",
          }),
    },
    {
      sourceId: "jsearch-rapidapi",
      sourceName: "JSearch Jobs API (RapidAPI)",
      category: "authorized_keyed_api",
      status: env.RAPIDAPI_KEY ? "available" : "unavailable",
      fetchedCount: 0,
      relevantCount: 0,
      ...(env.RAPIDAPI_KEY
        ? {}
        : {
            reason:
              "Missing RAPIDAPI_KEY in backend/.env (no fake jobs generated).",
          }),
    },
  ];
}

jobsRouter.get("/discovery/status", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const settings = await prisma.automationSetting.findUnique({
      where: { userId },
      select: { autoDiscoverJobs: true, timezone: true },
    });

    const [latestRun, schedulerStatus, last24HoursStoredCount] =
      await Promise.all([
        prisma.discoveryRun.findFirst({
          where: { userId },
          orderBy: { createdAt: "desc" },
        }),
        getSchedulerStatus(settings?.timezone),
        prisma.job.count({
          where: {
            userId,
            postedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          },
        }),
      ]);

    res.json({
      success: true,
      data: {
        preferences: DEFAULT_USER_PREFERENCES,
        scheduler: schedulerStatus,
        autoDiscoverJobs: settings?.autoDiscoverJobs ?? false,
        last24HoursStoredCount,
        latestRun,
        sources: latestRun
          ? (latestRun.sourceStatuses as unknown as SourceStatus[])
          : buildDefaultSourceStatuses(),
      },
    });
  } catch (err) {
    next(err);
  }
});

jobsRouter.post(
  "/discover",
  validate({ body: discoverJobsSchema.optional() }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body =
        (req.validated?.body as z.infer<typeof discoverJobsSchema> | undefined) ??
        {};

      const [summary, scheduler] = await Promise.all([
        runJobDiscoveryForUser(userId, {
          triggerType: "MANUAL",
          customBoards: body.customBoards,
        }),
        getSchedulerStatus(),
      ]);

      res.json({
        success: true,
        data: {
          ...summary,
          scheduler,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.post(
  "/discovery/schedule",
  validate({ body: scheduleDiscoverySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { enabled, cron, timezone } = req.validated!.body as z.infer<
        typeof scheduleDiscoverySchema
      >;

      const scheduler = await scheduleUserDiscovery(
        userId,
        enabled,
        cron,
        timezone
      );
      if (!scheduler.available) {
        throw new AppError(
          scheduler.reason ?? "BullMQ scheduler requires an active Redis connection",
          503,
          "SCHEDULER_UNAVAILABLE",
          { scheduler }
        );
      }

      res.json({
        success: true,
        data: {
          enabled,
          scheduler,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

jobsRouter.get(
  "/",
  validate({ query: listJobsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const {
        q,
        role,
        skills,
        location,
        maxExperience,
        minSalary,
        minMatch,
        last24h,
        workMode,
        status,
        savedOnly,
        limit,
        offset,
      } = req.validated!.query as z.infer<typeof listJobsQuerySchema>;

      const andConditions: Prisma.JobWhereInput[] = [];

      if (q) {
        andConditions.push({
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { location: { contains: q, mode: "insensitive" } },
            { source: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { company: { name: { contains: q, mode: "insensitive" } } },
          ],
        });
      }

      if (role) {
        andConditions.push({
          title: { contains: role, mode: "insensitive" },
        });
      }

      if (minMatch !== undefined) {
        andConditions.push({
          jobMatches: {
            some: {
              userId,
              matchScore: { gte: minMatch },
            },
          },
        });
      }

      if (skills && skills.length > 0) {
        andConditions.push({
          OR: skills.map((skill) => ({
            OR: [
              { skills: { has: skill } },
              { title: { contains: skill, mode: "insensitive" } },
              { description: { contains: skill, mode: "insensitive" } },
            ],
          })),
        });
      }

      if (location) {
        const locLower = location.toLowerCase();
        if (locLower === "remote india" || locLower === "remote") {
          andConditions.push({
            OR: [
              { workMode: "REMOTE" },
              { location: { contains: "remote", mode: "insensitive" } },
            ],
          });
        } else {
          andConditions.push({
            location: { contains: location, mode: "insensitive" },
          });
        }
      }

      if (maxExperience !== undefined) {
        andConditions.push({
          OR: [
            { experienceMinYears: null },
            { experienceMinYears: { lte: maxExperience } },
          ],
        });
      }

      if (minSalary !== undefined) {
        andConditions.push({
          OR: [
            { salaryMax: { gte: minSalary } },
            { salaryMin: { gte: minSalary } },
          ],
        });
      }

      if (last24h) {
        andConditions.push({
          postedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        });
      }

      const where: Prisma.JobWhereInput = {
        userId,
        ...(workMode ? { workMode } : {}),
        ...(status ? { status } : {}),
        ...(savedOnly ? { isSaved: true } : {}),
        ...(andConditions.length > 0 ? { AND: andConditions } : {}),
      };

      const [rawItems, total, last24HoursCount] = await Promise.all([
        prisma.job.findMany({
          where,
          include: {
            company: true,
            jobMatches: {
              where: { userId },
              take: 1,
            },
            applications: {
              where: { userId },
              select: { id: true, status: true },
              take: 1,
            },
          },
          orderBy: { postedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.job.count({ where }),
        prisma.job.count({
          where: {
            userId,
            postedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          },
        }),
      ]);

      const items = rawItems.map((job) => {
        const score = job.jobMatches[0]?.matchScore ?? null;
        return {
          ...job,
          matchLabel: score !== null ? classifyMatchScore(score) : null,
          postedWithin24h: isPostedWithinLast24Hours(job.postedAt),
        };
      });

      res.json({
        success: true,
        data: {
          items,
          total,
          last24HoursCount,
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
  "/matched",
  validate({ query: listJobsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { minMatch, role, location, workMode, maxExperience, limit, offset } =
        req.validated!.query as z.infer<typeof listJobsQuerySchema>;

      const minScore = minMatch ?? 50;
      const where: Prisma.JobMatchWhereInput = {
        userId,
        matchScore: { gte: minScore },
        job: {
          ...(role ? { title: { contains: role, mode: "insensitive" } } : {}),
          ...(location
            ? { location: { contains: location, mode: "insensitive" } }
            : {}),
          ...(workMode ? { workMode } : {}),
          ...(maxExperience !== undefined
            ? {
                OR: [
                  { experienceMinYears: null },
                  { experienceMinYears: { lte: maxExperience } },
                ],
              }
            : {}),
        },
      };

      const [matches, total] = await Promise.all([
        prisma.jobMatch.findMany({
          where,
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
          orderBy: [{ matchScore: "desc" }, { job: { postedAt: "desc" } }],
          take: limit,
          skip: offset,
        }),
        prisma.jobMatch.count({ where }),
      ]);

      const items = matches.map((m) => ({
        ...m.job,
        matchScore: m.matchScore,
        matchLabel: classifyMatchScore(m.matchScore),
        matchedSkills: m.matchedSkills,
        missingSkills: m.missingSkills,
        postedWithin24h: isPostedWithinLast24Hours(m.job.postedAt),
      }));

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
  "/discovered",
  validate({ query: listJobsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { q, role, location, workMode, limit, offset } = req.validated!
        .query as z.infer<typeof listJobsQuerySchema>;
      const where: Prisma.JobWhereInput = {
        userId,
        isExpired: false,
        ...(role ? { title: { contains: role, mode: "insensitive" } } : {}),
        ...(location
          ? { location: { contains: location, mode: "insensitive" } }
          : {}),
        ...(workMode ? { workMode } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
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
            jobMatches: { where: { userId }, take: 1 },
            applications: {
              where: { userId },
              select: { id: true, status: true },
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
          items: items.map((j) => ({
            ...j,
            postedWithin24h: isPostedWithinLast24Hours(j.postedAt),
            matchLabel: j.jobMatches[0]
              ? classifyMatchScore(j.jobMatches[0].matchScore)
              : null,
          })),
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
  "/matches",
  validate({ query: listJobsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { minMatch, limit, offset } = req.validated!.query as z.infer<
        typeof listJobsQuerySchema
      >;
      const where: Prisma.JobMatchWhereInput = {
        userId,
        matchScore: { gte: minMatch ?? 50 },
      };
      const [matches, total] = await Promise.all([
        prisma.jobMatch.findMany({
          where,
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
          orderBy: [{ matchScore: "desc" }, { job: { postedAt: "desc" } }],
          take: limit,
          skip: offset,
        }),
        prisma.jobMatch.count({ where }),
      ]);
      res.json({
        success: true,
        data: {
          items: matches.map((m) => ({
            ...m.job,
            matchScore: m.matchScore,
            matchLabel: classifyMatchScore(m.matchScore),
            eligibilityStatus: m.eligibilityStatus,
            experienceCompatible: m.experienceCompatible,
            matchedSkills: m.matchedSkills,
            missingSkills: m.missingSkills,
            postedWithin24h: isPostedWithinLast24Hours(m.job.postedAt),
          })),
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

      const score = job.jobMatches[0]?.matchScore ?? null;
      res.json({
        success: true,
        data: {
          ...job,
          matchLabel: score !== null ? classifyMatchScore(score) : null,
          postedWithin24h: isPostedWithinLast24Hours(job.postedAt),
        },
      });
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
            applications: { where: { userId }, select: { id: true, status: true }, take: 1 },
          },
        });
      });

      res.status(201).json({
        success: true,
        data: job
          ? { ...job, postedWithin24h: isPostedWithinLast24Hours(job.postedAt) }
          : null,
      });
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
            applications: { where: { userId }, select: { id: true, status: true }, take: 1 },
          },
        });
      });

      res.json({
        success: true,
        data: updated
          ? {
              ...updated,
              postedWithin24h: isPostedWithinLast24Hours(updated.postedAt),
            }
          : null,
      });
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
