import {
  AccountStatus,
  Prisma,
  ReportCategory,
  ReportStatus,
  ReportTargetType,
  type PrismaClient,
} from "@prisma/client";
import type { CreateReportInput, UpdateReportInput } from "@securechat/shared";
import { AuditService } from "../audit/audit.service";

export class ReportNotFoundError extends Error {}
export class SelfReportError extends Error {}

export type ReportActor = {
  userId: string;
  username: string;
};

export class ReportsService {
  constructor(
    private readonly db: PrismaClient,
    private readonly audit: AuditService = new AuditService(db),
  ) {}

  async createReport(reporterId: string, input: CreateReportInput) {
    let targetUserId: string | null = null;
    let targetConversationId: string | null = null;
    let targetMessageId: string | null = null;

    if (input.targetType === ReportTargetType.USER) {
      if (input.targetUserId === reporterId) throw new SelfReportError();
      const targetUser = await this.db.user.findFirst({
        where: {
          id: input.targetUserId!,
          accountStatus: { not: AccountStatus.FINALIZING },
        },
        select: { id: true },
      });
      if (!targetUser) throw new ReportNotFoundError();
      targetUserId = targetUser.id;
    } else if (input.targetType === ReportTargetType.CONVERSATION) {
      const membership = await this.db.conversationMember.findFirst({
        where: {
          conversationId: input.targetConversationId!,
          userId: reporterId,
          leftAt: null,
        },
        select: { conversationId: true },
      });
      if (!membership) throw new ReportNotFoundError();
      targetConversationId = membership.conversationId;
    } else {
      const message = await this.db.message.findUnique({
        where: { id: input.targetMessageId! },
        select: { id: true, conversationId: true, senderId: true },
      });
      if (!message) throw new ReportNotFoundError();
      if (input.targetConversationId && message.conversationId !== input.targetConversationId) {
        throw new ReportNotFoundError();
      }
      const membership = await this.db.conversationMember.findFirst({
        where: {
          conversationId: message.conversationId,
          userId: reporterId,
          leftAt: null,
        },
        select: { conversationId: true },
      });
      if (!membership) throw new ReportNotFoundError();
      targetMessageId = message.id;
      targetConversationId = message.conversationId;
      if (message.senderId && message.senderId !== reporterId) {
        targetUserId = message.senderId;
      }
    }

    const details = input.details?.trim() ? input.details.trim() : null;

    return this.db.report.create({
      data: {
        reporterId,
        targetType: input.targetType,
        targetUserId,
        targetConversationId,
        targetMessageId,
        category: input.category,
        details,
      },
      select: {
        id: true,
        targetType: true,
        category: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async listReports(filters: {
    status?: ReportStatus;
    category?: ReportCategory;
    q?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.ReportWhereInput = {};
    if (filters.status) where.status = filters.status;
    if (filters.category) where.category = filters.category;
    if (filters.q) {
      where.OR = [
        { resolutionNote: { contains: filters.q, mode: "insensitive" } },
        { reporter: { is: { username: { contains: filters.q, mode: "insensitive" } } } },
        { targetUser: { is: { username: { contains: filters.q, mode: "insensitive" } } } },
      ];
    }

    const skip = (filters.page - 1) * filters.limit;
    const [reports, total] = await Promise.all([
      this.db.report.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: filters.limit,
        select: {
          id: true,
          targetType: true,
          targetMessageId: true,
          details: true,
          category: true,
          status: true,
          resolutionNote: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          reporter: { select: { id: true, username: true } },
          targetUser: { select: { id: true, username: true, accountStatus: true, role: true } },
          reviewedBy: { select: { id: true, username: true } },
        },
      }),
      this.db.report.count({ where }),
    ]);

    return {
      reports: reports.map((report) => ({
        id: report.id,
        targetType: report.targetType,
        category: report.category,
        status: report.status,
        resolutionNote: report.resolutionNote,
        reviewedAt: report.reviewedAt,
        createdAt: report.createdAt,
        updatedAt: report.updatedAt,
        hasDetails: Boolean(report.details),
        hasTargetMessage: Boolean(report.targetMessageId),
        reporter: report.reporter,
        targetUser: report.targetUser,
        reviewedBy: report.reviewedBy,
      })),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }

  async getReportById(actor: ReportActor, reportId: string) {
    const report = await this.db.report.findUnique({
      where: { id: reportId },
      select: {
        id: true,
        reporterId: true,
        targetType: true,
        targetUserId: true,
        targetConversationId: true,
        targetMessageId: true,
        category: true,
        details: true,
        status: true,
        resolutionNote: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
        reporter: { select: { id: true, username: true } },
        targetUser: { select: { id: true, username: true, accountStatus: true, role: true } },
        targetMessage: {
          select: {
            id: true,
            conversationId: true,
            content: true,
            createdAt: true,
            sender: { select: { id: true, username: true } },
          },
        },
        reviewedBy: { select: { id: true, username: true } },
      },
    });
    if (!report) throw new ReportNotFoundError();

    let verifiedTargetMessage: {
      id: string;
      content: string;
      createdAt: Date;
      sender: { id: string; username: string } | null;
    } | null = null;

    if (report.targetType === ReportTargetType.MESSAGE && report.targetMessage) {
      const conversationMatches =
        !report.targetConversationId ||
        report.targetMessage.conversationId === report.targetConversationId;
      const membership = report.reporterId
        ? await this.db.conversationMember.findFirst({
            where: {
              conversationId: report.targetMessage.conversationId,
              userId: report.reporterId,
            },
            select: { conversationId: true },
          })
        : { conversationId: report.targetMessage.conversationId };

      if (conversationMatches && membership) {
        verifiedTargetMessage = {
          id: report.targetMessage.id,
          content: report.targetMessage.content,
          createdAt: report.targetMessage.createdAt,
          sender: report.targetMessage.sender,
        };
      }
    }

    await this.audit.record({
      actorId: actor.userId,
      actorUsername: actor.username,
      action: "REPORT_CONTENT_VIEWED",
      targetType: "REPORT",
      targetId: report.id,
      summary: `Viewed report ${report.id} (${report.targetType})`,
      metadata: {
        reportTargetType: report.targetType,
        category: report.category,
        hasMessageContent: Boolean(verifiedTargetMessage),
        hasDetails: Boolean(report.details),
        ...(report.targetMessageId ? { targetMessageId: report.targetMessageId } : {}),
        ...(report.targetUserId ? { targetUserId: report.targetUserId } : {}),
      },
    });

    return {
      id: report.id,
      targetType: report.targetType,
      category: report.category,
      details: report.details,
      status: report.status,
      resolutionNote: report.resolutionNote,
      reviewedAt: report.reviewedAt,
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
      reporter: report.reporter,
      targetUser: report.targetUser,
      targetMessage: verifiedTargetMessage,
      reviewedBy: report.reviewedBy,
    };
  }

  async updateReport(
    actor: ReportActor,
    reportId: string,
    input: UpdateReportInput,
  ) {
    const existing = await this.db.report.findUnique({
      where: { id: reportId },
      select: { id: true, status: true, category: true, targetType: true },
    });
    if (!existing) throw new ReportNotFoundError();

    const resolutionNote = input.resolutionNote?.trim() ? input.resolutionNote.trim() : null;

    return this.db.$transaction(async (tx) => {
      const updated = await tx.report.update({
        where: { id: reportId },
        data: {
          status: input.status,
          resolutionNote,
          reviewedById: actor.userId,
          reviewedAt: new Date(),
        },
        select: {
          id: true,
          targetType: true,
          category: true,
          status: true,
          resolutionNote: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          reporter: { select: { id: true, username: true } },
          targetUser: { select: { id: true, username: true, accountStatus: true, role: true } },
          reviewedBy: { select: { id: true, username: true } },
        },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "REPORT_UPDATED",
          targetType: "REPORT",
          targetId: reportId,
          summary: `Report ${reportId} moved from ${existing.status} to ${input.status}`,
          metadata: {
            previousStatus: existing.status,
            nextStatus: input.status,
            category: existing.category,
            targetType: existing.targetType,
          },
        },
        tx,
      );

      return updated;
    });
  }
}
