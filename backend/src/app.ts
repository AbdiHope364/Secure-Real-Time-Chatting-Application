import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { env, parseCorsOrigins } from "./config/env.js";
import { generalApiLimiter } from "./middleware/rateLimit.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { blocksRouter } from "./modules/blocks/blocks.routes.js";
import { conversationsRouter } from "./modules/conversations/conversations.routes.js";
import {
  conversationMessagesRouter,
  messagesRouter,
} from "./modules/messages/messages.routes.js";
import { privacyRouter } from "./modules/privacy/privacy.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { sessionsRouter } from "./modules/sessions/sessions.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";

export interface AppOptions {
  corsOrigin?: string;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  const allowedOrigins = options.corsOrigin ? parseCorsOrigins(options.corsOrigin) : env.corsOrigins;

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok" });
  });

  app.use("/api", generalApiLimiter);
  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/blocks", blocksRouter);
  app.use("/api/conversations", conversationsRouter);
  app.use("/api/conversations/:conversationId/messages", conversationMessagesRouter);
  app.use("/api/messages", messagesRouter);
  app.use("/api/sessions", sessionsRouter);
  app.use("/api/privacy", privacyRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/audit", auditRouter);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not Found" });
  });

  app.use(
    (
      err: Error & { type?: string; status?: number },
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      if (err.type === "entity.too.large" || err.status === 413) {
        res.status(413).json({ error: "Request body too large" });
        return;
      }
      if (err.type === "entity.parse.failed") {
        res.status(400).json({ error: "Invalid JSON payload" });
        return;
      }
      console.error("Unhandled error:", err.message);
      res.status(500).json({ error: "Internal Server Error" });
    },
  );

  return app;
}
