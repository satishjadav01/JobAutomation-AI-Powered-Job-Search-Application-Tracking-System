import { Router } from "express";
import { z } from "zod";
import { NotFoundError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get("/", async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
    res.json({ success: true, data: notifications });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch(
  "/:id/read",
  validate({ params: z.object({ id: z.string().min(1) }) }),
  async (req, res, next) => {
    try {
      const { id } = req.validated!.params as { id: string };
      const existing = await prisma.notification.findFirst({
        where: { id, userId: req.user!.id },
      });
      if (!existing) {
        throw new NotFoundError("Notification not found");
      }

      const updated = await prisma.notification.update({
        where: { id },
        data: { isRead: true },
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

notificationsRouter.post("/read-all", async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true },
    });
    res.json({ success: true, data: { updated: true } });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post("/test", async (req, res, next) => {
  try {
    const created = await prisma.notification.create({
      data: {
        userId: req.user!.id,
        title: "Test Notification Alert",
        description:
          "Your JobPilot AI notification chime and live alert pipeline are working.",
        href: "/dashboard",
        isRead: false,
      },
    });
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});
