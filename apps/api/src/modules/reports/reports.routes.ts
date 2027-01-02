import { ReportCategory, ReportStatus } from "@prisma/client";
import { createReportSchema, updateReportSchema } from "@securechat/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { authenticate } from "../../middleware/authenticate";
import { requireRole } from "../../middleware/authorize";
import { requireSameOrigin } from "../../middleware/csrf";
import type { AuthService } from "../auth/auth.service";
import { ReportNotFoundError, ReportsService, SelfReportError } from "./reports.service";

const reportIdSchema = z.string().cuid();
const listQuerySchema = z.object({
  status: z.nativeEnum(ReportStatus).optional(),
  category: z.nativeEnum(ReportCategory).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export function reportsRouter(service: ReportsService, authService: AuthService) {
  const router = Router();
  const submitLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many reports submitted. Please try again later." },
  });

  router.use(authenticate(authService));

  router.post("/", requireSameOrigin, submitLimiter, async (req, res, next) => {
    const body = createReportSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid report details" });
      return;
    }

    try {
      const report = await service.createReport(req.auth!.userId, body.data);
      res.status(201).json({ report });
    } catch (error) {
      if (error instanceof SelfReportError) {
        res.status(400).json({ error: "You cannot report your own account" });
        return;
      }
      if (error instanceof ReportNotFoundError) {
        res.status(404).json({ error: "Reported target was not found" });
        return;
      }
      next(error);
    }
  });

  router.get("/", requireRole("MODERATOR", "ADMIN"), async (req, res, next) => {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid report filter parameters" });
      return;
    }

    try {
      res.status(200).json(await service.listReports(query.data));
    } catch (error) {
      next(error);
    }
  });

  router.get("/:reportId", requireRole("MODERATOR", "ADMIN"), async (req, res, next) => {
    const reportId = reportIdSchema.safeParse(req.params.reportId);
    if (!reportId.success) {
      res.status(400).json({ error: "Invalid report ID" });
      return;
    }

    try {
      const report = await service.getReportById(
        { userId: req.auth!.userId, username: req.auth!.username },
        reportId.data,
      );
      res.status(200).json({ report });
    } catch (error) {
      if (error instanceof ReportNotFoundError) {
        res.status(404).json({ error: "Report not found" });
        return;
      }
      next(error);
    }
  });

  router.patch("/:reportId", requireRole("MODERATOR", "ADMIN"), requireSameOrigin, async (req, res, next) => {
    const reportId = reportIdSchema.safeParse(req.params.reportId);
    const body = updateReportSchema.safeParse(req.body);
    if (!reportId.success || !body.success) {
      res.status(400).json({ error: "Invalid report update request" });
      return;
    }

    try {
      const report = await service.updateReport(
        { userId: req.auth!.userId, username: req.auth!.username },
        reportId.data,
        body.data,
      );
      res.status(200).json({ report });
    } catch (error) {
      if (error instanceof ReportNotFoundError) {
        res.status(404).json({ error: "Report not found" });
        return;
      }
      next(error);
    }
  });

  return router;
}
