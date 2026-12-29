import type { Request, Response } from "express";
import { env } from "../config/env.js";

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }

  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }

  return cookies;
}

export function getRefreshCookie(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const value = cookies[env.refreshCookieName];
  return value && value.length > 0 ? value : null;
}

export function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(env.refreshCookieName, refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/api/auth",
    maxAge: env.refreshTtlMs,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(env.refreshCookieName, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/api/auth",
  });
}
