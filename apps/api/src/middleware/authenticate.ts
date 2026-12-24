import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import type { AuthenticatedSession, AuthService } from "../modules/auth/auth.service";

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedSession;
    }
  }
}

export function readSessionToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    if (part.slice(0, separator).trim() !== env.SESSION_COOKIE_NAME) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function authenticate(authService: AuthService) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = readSessionToken(req.headers.cookie);
    if (!token) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const auth = await authService.validateSession(token);
      if (!auth) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      req.auth = auth;
      next();
    } catch (error) {
      next(error);
    }
  };
}
