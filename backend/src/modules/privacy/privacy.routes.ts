import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { requireAuth } from "../../middleware/auth.js";
import { recordAuditLog } from "../audit/audit.service.js";

const consentSchema = z.object({
  policyVersion: z.string().trim().min(1).max(32),
});

export const privacyRouter = Router();
privacyRouter.use(requireAuth);

privacyRouter.get("/consents", async (req: Request, res: Response) => {
  const consents = await prisma.privacyConsent.findMany({
    where: { userId: req.user!.sub },
    orderBy: { acceptedAt: "desc" },
  });

  res.status(200).json({ consents });
});

privacyRouter.post("/consents", async (req: Request, res: Response) => {
  const parsed = consentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }

  const callerId = req.user!.sub;
  const { policyVersion } = parsed.data;

  const consent = await prisma.privacyConsent.upsert({
    where: { userId_policyVersion: { userId: callerId, policyVersion } },
    update: { acceptedAt: new Date(), revokedAt: null },
    create: { userId: callerId, policyVersion },
  });

  await recordAuditLog({
    actorId: callerId,
    action: "privacy.consent_accepted",
    targetType: "PrivacyConsent",
    targetId: consent.id,
    metadata: { policyVersion },
  });

  res.status(201).json({ consent });
});

privacyRouter.delete("/consents/:policyVersion", async (req: Request, res: Response) => {
  const policyVersion = String(req.params.policyVersion);
  const callerId = req.user!.sub;

  const updated = await prisma.privacyConsent.updateMany({
    where: { userId: callerId, policyVersion, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  if (updated.count === 0) {
    res.status(404).json({ error: "Active consent not found" });
    return;
  }

  await recordAuditLog({
    actorId: callerId,
    action: "privacy.consent_revoked",
    targetType: "PrivacyConsent",
    metadata: { policyVersion },
  });

  res.status(204).send();
});

privacyRouter.get("/export", async (req: Request, res: Response) => {
  const callerId = req.user!.sub;

  const [profile, sessions, consents, blocks, memberships, sentMessages] = await Promise.all([
    prisma.user.findUnique({
      where: { id: callerId },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.session.findMany({
      where: { userId: callerId },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    }),
    prisma.privacyConsent.findMany({ where: { userId: callerId } }),
    prisma.block.findMany({
      where: { blockerId: callerId },
      select: { blockedId: true, createdAt: true },
    }),
    prisma.conversationMember.findMany({
      where: { userId: callerId },
      select: { conversationId: true, role: true, joinedAt: true, lastReadAt: true },
    }),
    prisma.message.findMany({
      where: { senderId: callerId },
      select: {
        id: true,
        conversationId: true,
        content: true,
        editedAt: true,
        deletedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  await recordAuditLog({
    actorId: callerId,
    action: "privacy.data_exported",
    targetType: "User",
    targetId: callerId,
  });

  res.status(200).json({
    exportedAt: new Date().toISOString(),
    profile,
    sessions,
    consents,
    blocks,
    memberships,
    sentMessages,
  });
});

privacyRouter.delete("/account", async (req: Request, res: Response) => {
  const callerId = req.user!.sub;
  const now = new Date();
  const suffix = `${callerId}_${now.getTime()}`;

  await prisma.$transaction([
    prisma.user.update({
      where: { id: callerId },
      data: {
        isActive: false,
        deletedAt: now,
        email: `deleted_${suffix}@deleted.local`,
        username: `deleted_${suffix}`,
        displayName: "Deleted User",
        passwordHash: "deleted",
      },
    }),
    prisma.session.updateMany({
      where: { userId: callerId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  await recordAuditLog({
    actorId: callerId,
    action: "account.deleted",
    targetType: "User",
    targetId: callerId,
  });

  res.status(204).send();
});
