import express, { type NextFunction, type Request, type Response } from "express";
// Load monorepo environment variables before @securechat/database initializes Prisma.
import { env } from "./config/env";
import { prisma } from "@securechat/database";
import { readSessionToken } from "./middleware/authenticate";
import { adminRouter } from "./modules/admin/admin.routes";
import { AdminService } from "./modules/admin/admin.service";
import { authRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { GmailPasswordResetDelivery } from "./modules/auth/gmail-password-reset.delivery";
import { sessionsRouter } from "./modules/sessions/sessions.routes";
import { privacyRouter } from "./modules/privacy/privacy.routes";
import { reportsRouter } from "./modules/reports/reports.routes";
import { ReportsService } from "./modules/reports/reports.service";
import { avatarRouter } from "./modules/users/avatar.routes";
import { searchRouter } from "./modules/users/search.routes";
import { usersRouter } from "./modules/users/users.routes";
import { ConversationsService } from "./modules/conversations/conversations.service";
import { conversationsRouter } from "./modules/conversations/conversations.routes";

const noBlockedIds = async (_userId: string): Promise<string[]> => [];
const platformSettingRetryAfter = new WeakMap<object, number>();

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

  const getPlatformStatus = async () => {
    const retryAfter = platformSettingRetryAfter.get(db) ?? 0;
    if (Date.now() < retryAfter) {
      return {
        registrationEnabled: true,
        maintenanceMode: false,
        maintenanceMessage: null,
      };
    }

    try {
      const setting = await (db as Partial<typeof prisma>).platformSetting?.findUnique?.({
        where: { id: "default" },
        select: {
          registrationEnabled: true,
          maintenanceMode: true,
          maintenanceMessage: true,
        },
      });
      platformSettingRetryAfter.delete(db);
      return {
        registrationEnabled: setting?.registrationEnabled ?? true,
        maintenanceMode: setting?.maintenanceMode ?? false,
        maintenanceMessage: setting?.maintenanceMessage ?? null,
      };
    } catch {
      platformSettingRetryAfter.set(db, Date.now() + 5_000);
      return {
        registrationEnabled: true,
        maintenanceMode: false,
        maintenanceMessage: null,
      };
    }
  };

  app.get("/api/platform/status", async (_req, res, next) => {
    try {
      res.status(200).json(await getPlatformStatus());
    } catch (error) {
      next(error);
    }
  });

  app.use(async (req, res, next) => {
    const maintenanceExempt =
      req.path === "/health" ||
      req.path === "/api/health" ||
      req.path === "/api/platform/status" ||
      req.path === "/api/auth/login" ||
      req.path === "/api/auth/logout" ||
      req.path === "/api/auth/session" ||
      req.path.startsWith("/api/admin");

    if (maintenanceExempt) {
      next();
      return;
    }

    try {
      const status = await getPlatformStatus();
      if (!status.maintenanceMode) {
        next();
        return;
      }

      const token = readSessionToken(req.headers.cookie);
      if (token) {
        const session = await authService.validateSession(token);
        if (session?.role === "ADMIN") {
          next();
          return;
        }
      }

      res.status(503).json({
        error: status.maintenanceMessage || "SecureChat is currently undergoing maintenance.",
      });
    } catch (error) {
      next(error);
    }
  });

  app.use("/api/auth", authRouter(authService, async () => (await getPlatformStatus()).registrationEnabled));
  app.use("/api/sessions", sessionsRouter(authService));
  app.use("/api/privacy", privacyRouter(db, authService));
  app.use("/api/users", searchRouter(db, blockedIds, authService));
  app.use("/api/users", usersRouter(db, blockedIds, authService));
  app.use("/api/users", avatarRouter(db, blockedIds, authService));
  app.use("/api/conversations", conversationsRouter(new ConversationsService(db), authService));
  app.use("/api/reports", reportsRouter(new ReportsService(db), authService));
  app.use("/api/admin", adminRouter(new AdminService(db, authService), authService));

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
