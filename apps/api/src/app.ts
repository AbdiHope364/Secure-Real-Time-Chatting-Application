import express, { type NextFunction, type Request, type Response } from "express";
import { prisma } from "@securechat/database";
import { env } from "./config/env";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { GmailPasswordResetDelivery } from "./modules/auth/gmail-password-reset.delivery";
import { sessionsRouter } from "./modules/sessions/sessions.routes";
import { privacyRouter } from "./modules/privacy/privacy.routes";
import { avatarRouter } from "./modules/users/avatar.routes";
import { searchRouter } from "./modules/users/search.routes";
import { usersRouter } from "./modules/users/users.routes";
import { ConversationsService } from "./modules/conversations/conversations.service";
import { conversationsRouter } from "./modules/conversations/conversations.routes";

const noBlockedIds = async (_userId: string): Promise<string[]> => [];

type AppDependencies = {
  db?: typeof prisma;
  blockedIds?: (userId: string) => Promise<string[]>;
};

export function createAuthService() {
  if (!env.GMAIL_SMTP_USER || !env.GMAIL_SMTP_APP_PASSWORD || !env.GMAIL_FROM_ADDRESS) {
    return new AuthService(prisma);
  }

  const delivery = new GmailPasswordResetDelivery({
    smtpUser: env.GMAIL_SMTP_USER,
    smtpAppPassword: env.GMAIL_SMTP_APP_PASSWORD,
    fromAddress: env.GMAIL_FROM_ADDRESS,
    passwordResetUrl: env.PASSWORD_RESET_URL,
  });

  return new AuthService(
    prisma,
    delivery,
    delivery,
  );
}

export function createApp(authService = createAuthService(), dependencies: AppDependencies = {}) {
  const db = dependencies.db ?? prisma;
  const blockedIds = dependencies.blockedIds ?? noBlockedIds;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(express.json({ limit: "100kb" }));

  app.get(["/health", "/api/health"], async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.status(200).json({ status: "ok", database: "connected" });
    } catch {
      res.status(503).json({ status: "error", database: "disconnected" });
    }
  });

  app.use("/api/auth", authRouter(authService));
  app.use("/api/sessions", sessionsRouter(authService));
  app.use("/api/privacy", privacyRouter(db, authService));
  app.use("/api/users", searchRouter(db, blockedIds, authService));
  app.use("/api/users", usersRouter(db, blockedIds, authService));
  app.use("/api/users", avatarRouter(db, blockedIds, authService));
  app.use("/api/conversations", conversationsRouter(new ConversationsService(db), authService));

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
