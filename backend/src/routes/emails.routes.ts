import { EmailCategory, EmailDirection, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { scheduleUserGmailSync } from "../queues/job-discovery.queue";
import {
  buildGmailAuthUrl,
  connectGmailWithAppPassword,
  getEmailDashboardStats,
  getGmailOAuthStatus,
  handleGmailOAuthCallback,
  processAndStoreInboundEmail,
  sendApprovedEmailReply,
  syncGmailMessages,
} from "../services/gmail/gmail.service";
import {
  classifyEmployerEmail,
  generateSuggestedReply,
} from "../services/gmail/email-classifier";

export const emailsRouter = Router();

const listEmailsQuerySchema = z.object({
  category: z.nativeEnum(EmailCategory).optional(),
  direction: z.nativeEnum(EmailDirection).optional(),
  unreadOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const syncEmailsBodySchema = z.object({
  maxResults: z.coerce.number().int().min(1).max(250).default(50),
  folder: z.enum(["ALL_MAIL", "INBOX"]).default("ALL_MAIL"),
});

const createEmailSchema = z.object({
  applicationId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  externalMessageId: z.string().trim().optional(),
  sender: z.string().trim().email(),
  recipient: z.string().trim().email(),
  subject: z.string().trim().min(1).max(240),
  bodyPreview: z.string().trim().min(1).max(4000),
  direction: z.nativeEnum(EmailDirection).default(EmailDirection.INBOUND),
});

const updateReplyDraftSchema = z.object({
  suggestedReply: z.string().trim().min(1).max(10000),
});

const sendReplySchema = z.object({
  approved: z.boolean(),
  replyText: z.string().trim().min(1).max(10000).optional(),
});

const connectAppPasswordSchema = z.object({
  gmailAddress: z.string().trim().email("Enter a valid Gmail address"),
  appPassword: z
    .string()
    .trim()
    .min(8, "Enter your 16-character Google App Password")
    .max(64),
});

// Public OAuth 2.0 callback verified via signed state JWT
emailsRouter.get("/oauth/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const errorParam =
    typeof req.query.error === "string" ? req.query.error : "";

  if (errorParam) {
    res.redirect(
      `${env.FRONTEND_URL}/emails?gmail_error=${encodeURIComponent(errorParam)}`
    );
    return;
  }

  if (!code || !state) {
    res.redirect(
      `${env.FRONTEND_URL}/emails?gmail_error=${encodeURIComponent("Missing OAuth code or state")}`
    );
    return;
  }

  try {
    const result = await handleGmailOAuthCallback({ code, state });
    void scheduleUserGmailSync(result.userId, true).catch(() => undefined);
    res.redirect(`${env.FRONTEND_URL}/emails?gmail=connected`);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Gmail OAuth callback failed";
    res.redirect(
      `${env.FRONTEND_URL}/emails?gmail_error=${encodeURIComponent(msg)}`
    );
  }
});

emailsRouter.use(requireAuth);

emailsRouter.get("/status", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [gmail, stats] = await Promise.all([
      getGmailOAuthStatus(userId),
      getEmailDashboardStats(userId),
    ]);

    res.json({
      success: true,
      data: {
        gmail,
        stats,
      },
    });
  } catch (err) {
    next(err);
  }
});

emailsRouter.get("/oauth/url", async (req, res, next) => {
  try {
    const authUrl = buildGmailAuthUrl(req.user!.id);
    res.json({
      success: true,
      data: { authUrl },
    });
  } catch (err) {
    next(err);
  }
});

emailsRouter.post(
  "/connect/app-password",
  validate({ body: connectAppPasswordSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { gmailAddress, appPassword } = req.validated!.body as z.infer<
        typeof connectAppPasswordSchema
      >;

      await connectGmailWithAppPassword({
        userId,
        gmailAddress,
        appPassword,
      });

      void scheduleUserGmailSync(userId, true).catch(() => undefined);

      const [gmail, stats] = await Promise.all([
        getGmailOAuthStatus(userId),
        getEmailDashboardStats(userId),
      ]);

      res.json({
        success: true,
        data: { gmail, stats },
      });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.get("/classification", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const grouped = await prisma.emailMessage.groupBy({
      by: ["category"],
      where: { userId },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    for (const row of grouped) counts[row.category] = row._count._all;
    res.json({ success: true, data: { counts } });
  } catch (err) {
    next(err);
  }
});

emailsRouter.post(
  "/:id/generate-reply",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { id } = req.validated!.params as { id: string };
      const [emailMsg, user] = await Promise.all([
        prisma.emailMessage.findFirst({
          where: { id, userId },
          include: {
            application: {
              include: { job: { include: { company: true } } },
            },
          },
        }),
        prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true },
        }),
      ]);
      if (!emailMsg) throw new NotFoundError("Email message not found");

      const classification = classifyEmployerEmail({
        subject: emailMsg.subject,
        body: emailMsg.bodyPreview,
        sender: emailMsg.sender,
      });

      const suggestedReply = generateSuggestedReply({
        candidateName: user?.fullName ?? "Candidate",
        category: classification.category,
        companyName:
          emailMsg.application?.companyName ??
          emailMsg.application?.job.company.name ??
          null,
        jobTitle:
          emailMsg.application?.jobTitle ??
          emailMsg.application?.job.title ??
          null,
        subject: emailMsg.subject,
      });

      const updated = await prisma.emailMessage.update({
        where: { id },
        data: { suggestedReply },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.delete("/oauth/disconnect", async (req, res, next) => {
  try {
    await prisma.gmailConnection.deleteMany({
      where: { userId: req.user!.id },
    });
    void scheduleUserGmailSync(req.user!.id, false).catch(() => undefined);
    res.json({
      success: true,
      data: { disconnected: true },
    });
  } catch (err) {
    next(err);
  }
});

emailsRouter.delete("/disconnect", async (req, res, next) => {
  try {
    await prisma.gmailConnection.deleteMany({
      where: { userId: req.user!.id },
    });
    void scheduleUserGmailSync(req.user!.id, false).catch(() => undefined);
    res.json({
      success: true,
      data: { disconnected: true },
    });
  } catch (err) {
    next(err);
  }
});

emailsRouter.post("/sync", async (req, res, next) => {
  try {
    const parsed = syncEmailsBodySchema.safeParse(req.body ?? {});
    const maxResults = parsed.success ? parsed.data.maxResults : 50;
    const folder = parsed.success ? parsed.data.folder : "ALL_MAIL";

    const result = await syncGmailMessages(req.user!.id, maxResults, folder);
    const [gmail, stats] = await Promise.all([
      getGmailOAuthStatus(req.user!.id),
      getEmailDashboardStats(req.user!.id),
    ]);
    res.json({
      success: true,
      data: {
        ...result,
        gmail,
        stats,
      },
    });
  } catch (err) {
    next(err);
  }
});

emailsRouter.get(
  "/",
  validate({ query: listEmailsQuerySchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { category, direction, unreadOnly, q, limit, offset } = req
        .validated!.query as z.infer<typeof listEmailsQuerySchema>;

      const where: Prisma.EmailMessageWhereInput = {
        userId,
        ...(category ? { category } : {}),
        ...(direction ? { direction } : {}),
        ...(unreadOnly ? { isRead: false } : {}),
        ...(q
          ? {
              OR: [
                { sender: { contains: q, mode: "insensitive" } },
                { recipient: { contains: q, mode: "insensitive" } },
                { subject: { contains: q, mode: "insensitive" } },
                { bodyPreview: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const [items, totalMatching, stats, gmail] = await Promise.all([
        prisma.emailMessage.findMany({
          where,
          include: {
            application: {
              include: {
                job: { include: { company: true } },
              },
            },
          },
          orderBy: { receivedAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.emailMessage.count({ where }),
        getEmailDashboardStats(userId),
        getGmailOAuthStatus(userId),
      ]);

      res.json({
        success: true,
        data: {
          items,
          totalMatching,
          stats,
          gmail,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.post(
  "/",
  validate({ body: createEmailSchema }),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const body = req.validated!.body as z.infer<typeof createEmailSchema>;

      if (body.applicationId) {
        const app = await prisma.application.findFirst({
          where: { id: body.applicationId, userId },
          select: { id: true },
        });
        if (!app) {
          throw new NotFoundError("Referenced application not found");
        }
      }

      if (body.direction === EmailDirection.OUTBOUND) {
        const email = await prisma.emailMessage.create({
          data: {
            userId,
            applicationId: body.applicationId,
            externalMessageId: body.externalMessageId,
            sender: body.sender,
            recipient: body.recipient,
            subject: body.subject,
            bodyPreview: body.bodyPreview,
            direction: EmailDirection.OUTBOUND,
            isRead: true,
          },
        });
        res.status(201).json({ success: true, data: email });
        return;
      }

      const result = await processAndStoreInboundEmail({
        userId,
        externalMessageId: body.externalMessageId,
        sender: body.sender,
        recipient: body.recipient,
        subject: body.subject,
        bodyPreview: body.bodyPreview,
        explicitApplicationId: body.applicationId,
      });

      res.status(201).json({
        success: true,
        data: result.email,
      });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.patch(
  "/:id/reply",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: updateReplyDraftSchema,
  }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const { suggestedReply } = req.validated!.body as z.infer<
        typeof updateReplyDraftSchema
      >;

      const existing = await prisma.emailMessage.findFirst({
        where: { id, userId: req.user!.id },
      });
      if (!existing) {
        throw new NotFoundError("Email message not found");
      }

      const updated = await prisma.emailMessage.update({
        where: { id },
        data: { suggestedReply },
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.post(
  "/:id/send-reply",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: sendReplySchema,
  }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const { approved, replyText } = req.validated!.body as z.infer<
        typeof sendReplySchema
      >;

      const updated = await sendApprovedEmailReply({
        userId: req.user!.id,
        emailId: id,
        approved,
        replyText,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.patch(
  "/:id/read",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.emailMessage.findFirst({
        where: { id, userId: req.user!.id },
      });
      if (!existing) {
        throw new NotFoundError("Email message not found");
      }

      const updated = await prisma.emailMessage.update({
        where: { id },
        data: { isRead: true },
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

emailsRouter.delete(
  "/:id",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.emailMessage.findFirst({
        where: { id, userId: req.user!.id },
      });
      if (!existing) {
        throw new NotFoundError("Email message not found");
      }

      await prisma.emailMessage.delete({ where: { id } });
      res.json({ success: true, data: { deletedId: id } });
    } catch (err) {
      next(err);
    }
  }
);
