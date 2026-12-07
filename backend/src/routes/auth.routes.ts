import { Router } from "express";
import { env } from "../config/env";
import { ConflictError, UnauthorizedError } from "../lib/errors";
import {
  getAuthCookieOptions,
  signAccessToken,
  verifyAccessToken,
} from "../lib/jwt";
import { hashPassword, verifyPassword } from "../lib/password";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { loginSchema, registerSchema } from "../schemas/auth.schema";

export const authRouter = Router();

authRouter.post(
  "/register",
  validate({ body: registerSchema }),
  async (req, res, next) => {
    try {
      const { fullName, email, password } = req.validated!.body as {
        fullName: string;
        email: string;
        password: string;
      };

      const existing = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (existing) {
        throw new ConflictError("An account with this email already exists");
      }

      const passwordHash = await hashPassword(password);

      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            fullName,
            email,
            passwordHash,
            profile: {
              create: {
                headline: "Job Seeker",
                preferredWorkMode: "REMOTE",
              },
            },
            automationSettings: {
              create: {},
            },
            notifications: {
              create: {
                title: "Welcome to JobPilot AI",
                description:
                  "Your workspace is connected to PostgreSQL. Add your resume and target roles to get started.",
                href: "/resume",
              },
            },
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            tokenVersion: true,
            createdAt: true,
          },
        });
        return created;
      });

      const token = signAccessToken({
        sub: user.id,
        email: user.email,
        tokenVersion: user.tokenVersion,
      });

      res.cookie(env.COOKIE_NAME, token, getAuthCookieOptions(false));
      res.status(201).json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            createdAt: user.createdAt,
          },
          token,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/login",
  validate({ body: loginSchema }),
  async (req, res, next) => {
    try {
      const { email, password } = req.validated!.body as {
        email: string;
        password: string;
      };

      const user = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          fullName: true,
          passwordHash: true,
          tokenVersion: true,
          createdAt: true,
        },
      });

      if (!user) {
        throw new UnauthorizedError("Invalid email or password");
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError("Invalid email or password");
      }

      const token = signAccessToken({
        sub: user.id,
        email: user.email,
        tokenVersion: user.tokenVersion,
      });

      res.cookie(env.COOKIE_NAME, token, getAuthCookieOptions(false));
      res.json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            createdAt: user.createdAt,
          },
          token,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post("/logout", async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const rawToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : (req.cookies?.[env.COOKIE_NAME] as string | undefined);

    if (rawToken) {
      try {
        const payload = verifyAccessToken(rawToken);
        await prisma.user.update({
          where: { id: payload.sub },
          data: { tokenVersion: { increment: 1 } },
        });
      } catch {
        // Ignore invalid/expired token on logout; still clear cookie cleanly.
      }
    }

    res.clearCookie(env.COOKIE_NAME, getAuthCookieOptions(true));
    res.json({
      success: true,
      data: { message: "Logged out successfully" },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        createdAt: true,
        profile: {
          select: {
            id: true,
            headline: true,
            location: true,
            targetRole: true,
          },
        },
        _count: {
          select: {
            notifications: { where: { isRead: false } },
            emailMessages: { where: { isRead: false, direction: "INBOUND" } },
          },
        },
      },
    });

    res.json({
      success: true,
      data: user,
    });
  } catch (err) {
    next(err);
  }
});
