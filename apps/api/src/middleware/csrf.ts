import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

export function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  if (req.get("origin") !== env.APP_ORIGIN) {
    res.status(403).json({ error: "Invalid request origin" });
    return;
  }
  next();
}
