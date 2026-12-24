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

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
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
    const token = readCookie(req.headers.cookie, env.SESSION_COOKIE_NAME);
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
