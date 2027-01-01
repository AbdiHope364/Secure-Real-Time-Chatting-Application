import {
  AccountStatus,
  Prisma,
  ReportStatus,
  UserRole,
  type PrismaClient,
} from "@prisma/client";
import type { UpdatePlatformSettingsInput } from "@securechat/shared";
import { env } from "../../config/env";
import { AuditService } from "../audit/audit.service";
import { AccountDeletionFinalizer } from "../auth/account-deletion.service";
import { type AuthService, USERNAME_RESERVATION_DAYS } from "../auth/auth.service";
import { deleteAvatarFile } from "../users/avatar.service";

export class AdminNotFoundError extends Error {}
export class AdminConflictError extends Error {}
export class AdminValidationError extends Error {}

export type AdminActor = {
  userId: string;
  username: string;
};

const DEFAULT_PLATFORM_SETTINGS = {
  id: "default",
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceMessage: null as string | null,
  maxGroupMembers: 50,
};

export class AdminService {
  constructor(
    private readonly db: PrismaClient,
    private readonly authService: AuthService,
    private readonly audit: AuditService = new AuditService(db),
  ) {}

  async getOverview() {
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const staleClaimBefore = new Date(now.getTime() - 15 * 60 * 1000);

    const dbStartedAt = Date.now();
    const dbCheckPromise = typeof this.db.$queryRaw === "function"
      ? Promise.resolve(this.db.$queryRaw`SELECT 1`)
          .then(() => ({ status: "connected" as const, latencyMs: Date.now() - dbStartedAt }))
          .catch(() => ({ status: "disconnected" as const, latencyMs: null as number | null }))
      : Promise.resolve({ status: "connected" as const, latencyMs: null as number | null });

    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      pendingDeletionUsers,
      finalizingUsers,
      adminUsers,
      moderatorUsers,
      newLast24h,
      newLast7d,
      activeSessions,
      staleSessions,
      adminActiveSessions,
      activeResetTokens,
      dueAccountDeletions,
      openReports,
      underReviewReports,
      resolvedReports,
      dismissedReports,
      openReportCategories,
      usernameReservations,
      expiredReservations,
      suspendedList,
      pendingDeletionList,
      platformSettings,
      recentAuditLogs,
      dbHealth,
    ] = await Promise.all([
      this.db.user.count(),
      this.db.user.count({ where: { accountStatus: AccountStatus.ACTIVE } }),
      this.db.user.count({ where: { accountStatus: AccountStatus.SUSPENDED } }),
      this.db.user.count({ where: { accountStatus: AccountStatus.PENDING_DELETION } }),
      this.db.user.count({ where: { accountStatus: AccountStatus.FINALIZING } }),
      this.db.user.count({ where: { role: UserRole.ADMIN } }),
      this.db.user.count({ where: { role: UserRole.MODERATOR } }),
      this.db.user.count({ where: { createdAt: { gte: last24h } } }),
      this.db.user.count({ where: { createdAt: { gte: last7d } } }),
      this.db.session.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
      this.db.session.count({
        where: { OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }] },
      }),
      this.db.session.count({
        where: {
          revokedAt: null,
          expiresAt: { gt: now },
          user: { is: { role: UserRole.ADMIN } },
        },
      }),
      this.db.passwordResetToken.count({
        where: { consumedAt: null, expiresAt: { gt: now } },
      }),
      this.db.user.count({
        where: {
          OR: [
            { accountStatus: AccountStatus.PENDING_DELETION, deletionDueAt: { lte: now } },
            { accountStatus: AccountStatus.FINALIZING, deletionFinalizationStartedAt: { lte: staleClaimBefore } },
          ],
        },
      }),
      this.db.report.count({ where: { status: ReportStatus.OPEN } }),
      this.db.report.count({ where: { status: ReportStatus.UNDER_REVIEW } }),
      this.db.report.count({ where: { status: ReportStatus.RESOLVED } }),
      this.db.report.count({ where: { status: ReportStatus.DISMISSED } }),
      typeof this.db.report.groupBy === "function"
        ? this.db.report.groupBy({
            by: ["category"],
            where: { status: { in: [ReportStatus.OPEN, ReportStatus.UNDER_REVIEW] } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      this.db.usernameReservation.count({ where: { expiresAt: { gt: now } } }),
      this.db.usernameReservation.count({ where: { expiresAt: { lte: now } } }),
      typeof this.db.user.findMany === "function"
        ? this.db.user.findMany({
            where: { accountStatus: AccountStatus.SUSPENDED },
            orderBy: { suspendedAt: "desc" },
            take: 5,
            select: {
              id: true,
              username: true,
              role: true,
              suspendedAt: true,
              suspendedReason: true,
            },
          })
        : Promise.resolve([]),
      typeof this.db.user.findMany === "function"
        ? this.db.user.findMany({
            where: { accountStatus: AccountStatus.PENDING_DELETION },
            orderBy: { deletionDueAt: "asc" },
            take: 5,
            select: {
              id: true,
              username: true,
              role: true,
              deletionRequestedAt: true,
              deletionDueAt: true,
            },
          })
        : Promise.resolve([]),
      this.getPlatformSettings(),
      this.db.adminAuditLog.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 10,
      }),
      dbCheckPromise,
    ]);

    return {
      users: {
        total: totalUsers,
        active: activeUsers,
        suspended: suspendedUsers,
        pendingDeletion: pendingDeletionUsers,
        finalizing: finalizingUsers,
        admins: adminUsers,
        moderators: moderatorUsers,
        newLast24h,
        newLast7d,
      },
      sessions: {
        active: activeSessions,
        stale: staleSessions,
        adminActive: adminActiveSessions,
      },
      security: {
        activeResetTokens,
        dueAccountDeletions,
        expiredReservations,
      },
      reports: {
        open: openReports,
        underReview: underReviewReports,
        resolved: resolvedReports,
        dismissed: dismissedReports,
        openByCategory: openReportCategories.map((entry) => ({
          category: entry.category,
          count: entry._count._all,
        })),
      },
      attention: {
        suspendedUsers: suspendedList,
        pendingDeletionUsers: pendingDeletionList,
      },
      usernameReservations,
      platformSettings,
      recentAuditLogs,
      runtime: {
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        environment: env.NODE_ENV,
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        databaseStatus: dbHealth.status,
        databaseLatencyMs: dbHealth.latencyMs,
      },
    };
  }

  async listUsers(filters: {
    q?: string;
    role?: UserRole;
    status?: AccountStatus;
    page: number;
    limit: number;
  }) {
    const where: Prisma.UserWhereInput = {};
    if (filters.role) where.role = filters.role;
    if (filters.status) where.accountStatus = filters.status;
    if (filters.q) {
      where.OR = [
        { username: { contains: filters.q, mode: "insensitive" } },
        { fullName: { contains: filters.q, mode: "insensitive" } },
        { email: { contains: filters.q, mode: "insensitive" } },
      ];
    }

    const now = new Date();
    const skip = (filters.page - 1) * filters.limit;
    const [users, total] = await Promise.all([
      this.db.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: filters.limit,
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          role: true,
          accountStatus: true,
          suspendedAt: true,
          suspendedReason: true,
          deletionRequestedAt: true,
          deletionDueAt: true,
          createdAt: true,
          updatedAt: true,
          profile: { select: { avatarFile: true } },
          _count: {
            select: {
              sessions: { where: { revokedAt: null, expiresAt: { gt: now } } },
              reportsAgainst: true,
            },
          },
        },
      }),
      this.db.user.count({ where }),
    ]);

    return {
      users: users.map((user) => ({
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        role: user.role,
        accountStatus: user.accountStatus,
        suspendedAt: user.suspendedAt,
        suspendedReason: user.suspendedReason,
        deletionRequestedAt: user.deletionRequestedAt,
        deletionDueAt: user.deletionDueAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        hasAvatar: Boolean(user.profile?.avatarFile),
        counts: {
          activeSessions: user._count.sessions,
          reportsAgainst: user._count.reportsAgainst,
        },
      })),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }

  async getUserDetails(userId: string) {
    const now = new Date();
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        role: true,
        accountStatus: true,
        suspendedAt: true,
        suspendedReason: true,
        deletionRequestedAt: true,
        deletionDueAt: true,
        createdAt: true,
        updatedAt: true,
        profile: { select: { bio: true, avatarFile: true } },
        privacy: true,
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          orderBy: { lastSeenAt: "desc" },
          select: {
            id: true,
            userAgent: true,
            createdAt: true,
            lastSeenAt: true,
            expiresAt: true,
          },
        },
        reportsAgainst: {
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            category: true,
            status: true,
            targetType: true,
            createdAt: true,
          },
        },
      },
    });
    if (!user) throw new AdminNotFoundError("User not found");

    const auditLogs = await this.db.adminAuditLog.findMany({
      where: { targetType: "USER", targetId: userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 15,
    });

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        role: user.role,
        accountStatus: user.accountStatus,
        suspendedAt: user.suspendedAt,
        suspendedReason: user.suspendedReason,
        deletionRequestedAt: user.deletionRequestedAt,
        deletionDueAt: user.deletionDueAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        bio: user.profile?.bio ?? "",
        hasAvatar: Boolean(user.profile?.avatarFile),
        privacy: user.privacy,
        sessions: user.sessions,
        reportsAgainst: user.reportsAgainst,
        auditLogs,
      },
    };
  }

  async updateUserRole(actor: AdminActor, userId: string, role: UserRole) {
    if (actor.userId === userId && role !== UserRole.ADMIN) {
      throw new AdminConflictError("You cannot demote your own administrator account");
    }

    return this.db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, role: true, accountStatus: true },
      });
      if (!target) throw new AdminNotFoundError("User not found");
      if (target.accountStatus === AccountStatus.FINALIZING) {
        throw new AdminConflictError("Account is finalizing deletion and cannot be modified");
      }

      if (target.role === UserRole.ADMIN && role !== UserRole.ADMIN && target.accountStatus === AccountStatus.ACTIVE) {
        const otherActiveAdmins = await tx.user.count({
          where: { id: { not: userId }, role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE },
        });
        if (otherActiveAdmins === 0) {
          throw new AdminConflictError("At least one active administrator is required");
        }
      }

      const updated = await tx.user.update({
        where: { id: userId },
        data: { role },
        select: { id: true, username: true, role: true, accountStatus: true },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_ROLE_CHANGED",
          targetType: "USER",
          targetId: userId,
          summary: `Changed @${target.username} role from ${target.role} to ${role}`,
          metadata: { previousRole: target.role, nextRole: role },
        },
        tx,
      );

      return updated;
    });
  }

  async suspendUser(actor: AdminActor, userId: string, reason: string) {
    if (actor.userId === userId) {
      throw new AdminConflictError("You cannot suspend your own administrator account");
    }

    const now = new Date();
    const trimmedReason = reason.trim();

    const updated = await this.db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, role: true, accountStatus: true },
      });
      if (!target) throw new AdminNotFoundError("User not found");
      if (target.accountStatus === AccountStatus.FINALIZING) {
        throw new AdminConflictError("Account is already finalizing deletion");
      }
      if (target.role === UserRole.ADMIN && target.accountStatus === AccountStatus.ACTIVE) {
        const otherActiveAdmins = await tx.user.count({
          where: { id: { not: userId }, role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE },
        });
        if (otherActiveAdmins === 0) {
          throw new AdminConflictError("Cannot suspend the last active administrator");
        }
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          accountStatus: AccountStatus.SUSPENDED,
          suspendedAt: now,
          suspendedReason: trimmedReason,
        },
        select: {
          id: true,
          username: true,
          accountStatus: true,
          suspendedAt: true,
          suspendedReason: true,
        },
      });

      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: now },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_SUSPENDED",
          targetType: "USER",
          targetId: userId,
          summary: `Suspended @${target.username}`,
          metadata: { reason: trimmedReason, previousStatus: target.accountStatus },
        },
        tx,
      );

      return user;
    });

    this.authService.disconnectUserSessions(userId);
    return updated;
  }

  async unsuspendUser(actor: AdminActor, userId: string) {
    return this.db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, accountStatus: true },
      });
      if (!target) throw new AdminNotFoundError("User not found");
      if (target.accountStatus !== AccountStatus.SUSPENDED) {
        throw new AdminConflictError("Account is not currently suspended");
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          accountStatus: AccountStatus.ACTIVE,
          suspendedAt: null,
          suspendedReason: null,
        },
        select: {
          id: true,
          username: true,
          accountStatus: true,
          suspendedAt: true,
          suspendedReason: true,
        },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_UNSUSPENDED",
          targetType: "USER",
          targetId: userId,
          summary: `Unsuspended @${target.username}`,
        },
        tx,
      );

      return user;
    });
  }

  async cancelUserDeletion(actor: AdminActor, userId: string) {
    return this.db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, accountStatus: true },
      });
      if (!target) throw new AdminNotFoundError("User not found");
      if (target.accountStatus !== AccountStatus.PENDING_DELETION) {
        throw new AdminConflictError("Account is not pending deletion");
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          accountStatus: AccountStatus.ACTIVE,
          deletionRequestedAt: null,
          deletionDueAt: null,
          deletionFinalizationStartedAt: null,
          deletionFinalizationClaimId: null,
        },
        select: { id: true, username: true, accountStatus: true },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_DELETION_CANCELLED",
          targetType: "USER",
          targetId: userId,
          summary: `Cancelled pending deletion for @${target.username}`,
        },
        tx,
      );

      return user;
    });
  }

  async revokeAllUserSessions(actor: AdminActor, userId: string) {
    const target = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true },
    });
    if (!target) throw new AdminNotFoundError("User not found");

    const now = new Date();
    const result = await this.db.$transaction(async (tx) => {
      const updated = await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_SESSIONS_REVOKED",
          targetType: "USER",
          targetId: userId,
          summary: `Revoked ${updated.count} active session(s) for @${target.username}`,
          metadata: { revokedCount: updated.count },
        },
        tx,
      );
      return updated.count;
    });

    this.authService.disconnectUserSessions(userId);
    return { revokedCount: result };
  }

  async revokeSession(actor: AdminActor, sessionId: string, expectedUserId?: string) {
    const session = await this.db.session.findUnique({
      where: { id: sessionId },
      include: { user: { select: { id: true, username: true } } },
    });
    if (!session || (expectedUserId && session.userId !== expectedUserId)) {
      throw new AdminNotFoundError("Session not found");
    }

    const now = new Date();
    await this.db.$transaction(async (tx) => {
      await tx.session.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "SESSION_REVOKED",
          targetType: "SESSION",
          targetId: sessionId,
          summary: `Revoked session ${sessionId} for @${session.user.username}`,
          metadata: { userId: session.userId },
        },
        tx,
      );
    });

    this.authService.disconnectSession(sessionId);
  }

  async deleteUserAvatar(actor: AdminActor, userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, profile: { select: { avatarFile: true } } },
    });
    if (!user) throw new AdminNotFoundError("User not found");

    await this.db.$transaction(async (tx) => {
      await tx.profile.updateMany({
        where: { userId },
        data: { avatarFile: null },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_AVATAR_DELETED",
          targetType: "USER",
          targetId: userId,
          summary: `Removed avatar for @${user.username}`,
        },
        tx,
      );
    });

    await deleteAvatarFile(user.profile?.avatarFile).catch(() => {});
  }

  async deleteUserAccount(actor: AdminActor, userId: string) {
    if (actor.userId === userId) {
      throw new AdminConflictError("You cannot delete your own administrator account");
    }

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        usernameNormalized: true,
        role: true,
        accountStatus: true,
        profile: { select: { avatarFile: true } },
      },
    });
    if (!user) throw new AdminNotFoundError("User not found");

    const now = new Date();
    const reservationExpiresAt = new Date(now.getTime() + USERNAME_RESERVATION_DAYS * 24 * 60 * 60 * 1000);

    await this.db.$transaction(async (tx) => {
      if (user.role === UserRole.ADMIN && user.accountStatus === AccountStatus.ACTIVE) {
        const otherActiveAdmins = await tx.user.count({
          where: { id: { not: userId }, role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE },
        });
        if (otherActiveAdmins === 0) {
          throw new AdminConflictError("Cannot delete the last active administrator");
        }
      }

      await tx.usernameReservation.upsert({
        where: { usernameNormalized: user.usernameNormalized },
        create: { usernameNormalized: user.usernameNormalized, expiresAt: reservationExpiresAt },
        update: { expiresAt: reservationExpiresAt },
      });
      await tx.session.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.profile.deleteMany({ where: { userId } });
      await tx.privacySetting.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USER_DELETED",
          targetType: "USER",
          targetId: userId,
          summary: `Permanently deleted account @${user.username}`,
          metadata: { username: user.username },
        },
        tx,
      );
    });

    await deleteAvatarFile(user.profile?.avatarFile).catch(() => {});
    this.authService.disconnectUserSessions(userId);
  }

  async listActiveSessions(filters: { q?: string; page: number; limit: number }) {
    const now = new Date();
    const where: Prisma.SessionWhereInput = {
      revokedAt: null,
      expiresAt: { gt: now },
      ...(filters.q
        ? {
            OR: [
              { userAgent: { contains: filters.q, mode: "insensitive" } },
              {
                user: {
                  is: {
                    OR: [
                      { username: { contains: filters.q, mode: "insensitive" } },
                      { email: { contains: filters.q, mode: "insensitive" } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const skip = (filters.page - 1) * filters.limit;
    const [sessions, total] = await Promise.all([
      this.db.session.findMany({
        where,
        orderBy: { lastSeenAt: "desc" },
        skip,
        take: filters.limit,
        select: {
          id: true,
          userId: true,
          userAgent: true,
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          user: {
            select: {
              id: true,
              username: true,
              email: true,
              role: true,
              accountStatus: true,
            },
          },
        },
      }),
      this.db.session.count({ where }),
    ]);

    return {
      sessions,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }

  async purgeExpiredSessions(actor: AdminActor) {
    const now = new Date();
    const deletedCount = await this.db.$transaction(async (tx) => {
      const deleted = await tx.session.deleteMany({
        where: {
          OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }],
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "EXPIRED_SESSIONS_PURGED",
          targetType: "SYSTEM",
          summary: `Purged ${deleted.count} expired or revoked session record(s)`,
          metadata: { deletedCount: deleted.count },
        },
        tx,
      );
      return deleted.count;
    });

    return { deletedCount };
  }

  async revokeAllNonAdminSessions(actor: AdminActor) {
    const now = new Date();
    const { revokedCount, affectedUserIds } = await this.db.$transaction(async (tx) => {
      const affected = await tx.session.findMany({
        where: {
          revokedAt: null,
          expiresAt: { gt: now },
          user: { is: { role: { not: UserRole.ADMIN } } },
        },
        select: { userId: true },
        distinct: ["userId"],
      });

      const updated = await tx.session.updateMany({
        where: {
          revokedAt: null,
          user: { is: { role: { not: UserRole.ADMIN } } },
        },
        data: { revokedAt: now },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "NON_ADMIN_SESSIONS_REVOKED",
          targetType: "SYSTEM",
          summary: `Revoked ${updated.count} active non-admin session(s) across ${affected.length} account(s)`,
          metadata: { revokedCount: updated.count, affectedUsers: affected.length },
        },
        tx,
      );

      return {
        revokedCount: updated.count,
        affectedUserIds: affected.map((entry) => entry.userId),
      };
    });

    for (const userId of affectedUserIds) {
      this.authService.disconnectUserSessions(userId);
    }

    return { revokedCount, affectedUsers: affectedUserIds.length };
  }

  async purgeExpiredReservations(actor: AdminActor) {
    const now = new Date();
    const deletedCount = await this.db.$transaction(async (tx) => {
      const deleted = await tx.usernameReservation.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "EXPIRED_RESERVATIONS_PURGED",
          targetType: "SYSTEM",
          summary: `Purged ${deleted.count} expired username reservation(s)`,
          metadata: { deletedCount: deleted.count },
        },
        tx,
      );
      return deleted.count;
    });

    return { deletedCount };
  }

  async listUsernameReservations(filters: { q?: string; page: number; limit: number }) {
    const where: Prisma.UsernameReservationWhereInput = filters.q
      ? { usernameNormalized: { contains: filters.q.trim().toLowerCase() } }
      : {};
    const skip = (filters.page - 1) * filters.limit;

    const [reservations, total] = await Promise.all([
      this.db.usernameReservation.findMany({
        where,
        orderBy: { expiresAt: "asc" },
        skip,
        take: filters.limit,
      }),
      this.db.usernameReservation.count({ where }),
    ]);

    return {
      reservations,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }

  async releaseUsernameReservation(actor: AdminActor, usernameNormalized: string) {
    const existing = await this.db.usernameReservation.findUnique({
      where: { usernameNormalized },
    });
    if (!existing) throw new AdminNotFoundError("Username reservation not found");

    await this.db.$transaction(async (tx) => {
      await tx.usernameReservation.delete({ where: { usernameNormalized } });
      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "USERNAME_RESERVATION_RELEASED",
          targetType: "RESERVATION",
          targetId: usernameNormalized,
          summary: `Released username reservation "${usernameNormalized}"`,
        },
        tx,
      );
    });
  }

  async runAccountDeletionFinalizer(actor: AdminActor) {
    const result = await new AccountDeletionFinalizer(this.db).finalizeDueAccounts();
    await this.audit.record({
      actorId: actor.userId,
      actorUsername: actor.username,
      action: "ACCOUNT_DELETION_FINALIZER_RUN",
      targetType: "SYSTEM",
      summary: `Ran deletion finalizer: ${result.finalized} finalized, ${result.failed} failed`,
      metadata: result,
    });
    return result;
  }

  async getPlatformSettings() {
    const saved = await this.db.platformSetting.findUnique({
      where: { id: "default" },
    });
    return saved ?? { ...DEFAULT_PLATFORM_SETTINGS, updatedById: null, updatedAt: new Date() };
  }

  async updatePlatformSettings(actor: AdminActor, input: UpdatePlatformSettingsInput) {
    const maintenanceMessage = input.maintenanceMessage === undefined
      ? undefined
      : input.maintenanceMessage === null || !input.maintenanceMessage.trim()
        ? null
        : input.maintenanceMessage.trim();

    return this.db.$transaction(async (tx) => {
      const updated = await tx.platformSetting.upsert({
        where: { id: "default" },
        create: {
          id: "default",
          registrationEnabled: input.registrationEnabled ?? DEFAULT_PLATFORM_SETTINGS.registrationEnabled,
          maintenanceMode: input.maintenanceMode ?? DEFAULT_PLATFORM_SETTINGS.maintenanceMode,
          maintenanceMessage: maintenanceMessage ?? null,
          maxGroupMembers: input.maxGroupMembers ?? DEFAULT_PLATFORM_SETTINGS.maxGroupMembers,
          updatedById: actor.userId,
        },
        update: {
          ...(input.registrationEnabled !== undefined ? { registrationEnabled: input.registrationEnabled } : {}),
          ...(input.maintenanceMode !== undefined ? { maintenanceMode: input.maintenanceMode } : {}),
          ...(maintenanceMessage !== undefined ? { maintenanceMessage } : {}),
          ...(input.maxGroupMembers !== undefined ? { maxGroupMembers: input.maxGroupMembers } : {}),
          updatedById: actor.userId,
        },
      });

      await this.audit.record(
        {
          actorId: actor.userId,
          actorUsername: actor.username,
          action: "PLATFORM_SETTINGS_UPDATED",
          targetType: "SYSTEM",
          targetId: "default",
          summary: "Updated platform settings",
          metadata: {
            registrationEnabled: updated.registrationEnabled,
            maintenanceMode: updated.maintenanceMode,
            maxGroupMembers: updated.maxGroupMembers,
          },
        },
        tx,
      );

      return updated;
    });
  }

  listAuditLogs(filters: {
    action?: string;
    targetType?: string;
    q?: string;
    page: number;
    limit: number;
  }) {
    return this.audit.list(filters);
  }
}
