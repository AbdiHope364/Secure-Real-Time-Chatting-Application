import type { UserRole } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      const message = allowedRoles.includes("MODERATOR")
        ? "Moderator access required"
        : "Administrator access required";
      res.status(403).json({ error: message });
      return;
    }

    next();
  };
}
