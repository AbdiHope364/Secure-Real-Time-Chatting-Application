import { Prisma, type PrismaClient } from "@prisma/client";

export type AuditLogInput = {
  actorId?: string | null;
  actorUsername: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  metadata?: Prisma.InputJsonValue;
};

type AuditClient = Pick<PrismaClient, "adminAuditLog">;

export class AuditService {
  constructor(private readonly db: PrismaClient) {}

  async record(input: AuditLogInput, client: AuditClient = this.db) {
    return client.adminAuditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorUsername: input.actorUsername,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        summary: input.summary.slice(0, 300),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    });
  }

  async list(filters: {
    action?: string;
    targetType?: string;
    q?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.AdminAuditLogWhereInput = {};
    if (filters.action) where.action = filters.action;
    if (filters.targetType) where.targetType = filters.targetType;
    if (filters.q) {
      where.OR = [
        { actorUsername: { contains: filters.q, mode: "insensitive" } },
        { action: { contains: filters.q, mode: "insensitive" } },
        { summary: { contains: filters.q, mode: "insensitive" } },
        { targetId: { contains: filters.q, mode: "insensitive" } },
      ];
    }

    const skip = (filters.page - 1) * filters.limit;
    const [logs, total] = await Promise.all([
      this.db.adminAuditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: filters.limit,
      }),
      this.db.adminAuditLog.count({ where }),
    ]);

    return {
      logs,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }
}
