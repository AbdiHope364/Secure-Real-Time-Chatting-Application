import express, { type NextFunction, type Request, type Response } from "express";
import { prisma } from "@securechat/database";
import { env } from "./config/env";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { sessionsRouter } from "./modules/sessions/sessions.routes";

export function createApp(authService = new AuthService(prisma)) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.use("/api/auth", authRouter(authService));
  app.use("/api/sessions", sessionsRouter(authService));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof SyntaxError && "body" in error) {
      res.status(400).json({ error: "Invalid JSON" });
      return;
    }

    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
