import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import type { UserRole } from "@prisma/client";
import { env } from "../config/env.js";

const BCRYPT_ROUNDS = 12;

export interface AccessTokenPayload {
  sub: string;
  email: string;
  username: string;
  role: UserRole;
  type: "access";
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  type: "refresh";
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function signAccessToken(payload: Omit<AccessTokenPayload, "type">): string {
  return jwt.sign({ ...payload, type: "access" }, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessExpiresIn as SignOptions["expiresIn"],
  });
}

export function signRefreshToken(payload: Omit<RefreshTokenPayload, "type">): string {
  return jwt.sign({ ...payload, type: "refresh" }, env.jwtRefreshSecret, {
    expiresIn: env.jwtRefreshExpiresIn as SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.jwtAccessSecret) as JwtPayload & AccessTokenPayload;
  if (!decoded || decoded.type !== "access" || typeof decoded.sub !== "string") {
    throw new Error("Invalid access token");
  }
  return {
    sub: decoded.sub,
    email: decoded.email,
    username: decoded.username,
    role: decoded.role,
    type: "access",
    ...(typeof decoded.exp === "number" ? { exp: decoded.exp } : {}),
  };
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.jwtRefreshSecret) as JwtPayload & RefreshTokenPayload;
  if (
    !decoded ||
    decoded.type !== "refresh" ||
    typeof decoded.sub !== "string" ||
    typeof decoded.sid !== "string"
  ) {
    throw new Error("Invalid refresh token");
  }
  return {
    sub: decoded.sub,
    sid: decoded.sid,
    type: "refresh",
  };
}
