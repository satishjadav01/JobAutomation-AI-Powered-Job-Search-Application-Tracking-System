import { EmailDirection } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";

export const emailsRouter = Router();

emailsRouter.use(requireAuth);

const createEmailSchema = z.object({
  applicationId: z.string().trim().optional(),
  sender: z.string().trim().email(),
  recipient: z.string().trim().email(),
  subject: z.string().trim().min(1).max(240),
  bodyPreview: z.string().trim().min(1).max(4000),
  direction: z.nativeEnum(EmailDirection).default(EmailDirection.INBOUND),
});

emailsRouter.get("/", async (req, res, next) => {
  try {
    const emails = await prisma.emailMessage.findMany({
      where: { userId: req.user!.id },
      include: {
        application: {
          include: {
            job: { include: { company: true } },
          },
        },
      },
      orderBy: { receivedAt: "desc" },
      take: 50,
    });
    res.json({ success: true, data: emails });
  } catch (err) {
    next(err);
  }
});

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

      const email = await prisma.emailMessage.create({
        data: {
          userId,
          ...body,
        },
      });
      res.status(201).json({ success: true, data: email });
    } catch (err) {
      next(err);
    }
  }
);
