import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";

export interface AuditEntryInput {
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export async function recordAuditLog(entry: AuditEntryInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        metadata: entry.metadata,
      },
    });
  } catch (err) {
    console.error("Failed to record audit log:", err);
  }
}
