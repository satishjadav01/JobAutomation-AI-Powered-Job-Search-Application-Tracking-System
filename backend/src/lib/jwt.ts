import type { CookieOptions } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";

export interface JwtPayload {
  sub: string;
  email: string;
  tokenVersion: number;
}

export function signAccessToken(payload: JwtPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export function verifyAccessToken(token: string): JwtPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    typeof decoded.email !== "string" ||
    typeof decoded.tokenVersion !== "number"
  ) {
    throw new Error("Invalid JWT payload");
  }
  return {
    sub: decoded.sub,
    email: decoded.email,
    tokenVersion: decoded.tokenVersion,
  };
}

export function getAuthCookieOptions(clear = false): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    ...(clear ? { maxAge: 0 } : { maxAge: 7 * 24 * 60 * 60 * 1000 }),
  };
}
