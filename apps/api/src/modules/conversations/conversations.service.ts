import {
  AccountStatus,
  ConversationRole,
  ConversationType,
  Prisma,
  UserRole,
  type PrismaClient,
} from "@prisma/client";
import { publishConversationChange } from "./conversation-events";

export class ConversationNotFoundError extends Error {}
export class ConversationForbiddenError extends Error {}
export class ConversationConflictError extends Error {}
export class InvalidConversationError extends Error {}
export class LastGroupAdminError extends Error {}
export class GroupMemberLimitError extends Error {}

const MAX_GROUP_MEMBERS = 50;
const DEFAULT_MESSAGE_PAGE_SIZE = 50;

function directKey(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort().join(":");
}

export class ConversationsService {
  constructor(private readonly db: PrismaClient) {}

  private async getMaxGroupMembers(): Promise<number> {
    try {
      const setting = await (this.db as Partial<PrismaClient>).platformSetting?.findUnique?.({
        where: { id: "default" },
        select: { maxGroupMembers: true },
      });
      return setting?.maxGroupMembers ?? MAX_GROUP_MEMBERS;
    } catch {
      return MAX_GROUP_MEMBERS;
    }
  }

  async createDirect(userId: string, otherUserId: string) {
    if (userId === otherUserId) throw new InvalidConversationError();

    const users = await this.db.user.findMany({
      where: {
        id: { in: [userId, otherUserId] },
        accountStatus: AccountStatus.ACTIVE,
        role: { not: UserRole.ADMIN },
      },
      select: { id: true },
    });
    if (users.length !== 2) throw new ConversationNotFoundError();

    const conversation = await this.db.conversation.upsert({
      where: { directKey: directKey(userId, otherUserId) },
      create: {
        type: ConversationType.DIRECT,
        directKey: directKey(userId, otherUserId),
        createdById: userId,
        members: {
          create: [{ userId }, { userId: otherUserId }],
        },
      },
      update: {},
      include: {
        members: {
          where: { leftAt: null },
          include: { user: { select: { id: true, username: true } } },
        },
      },
    });
    publishConversationChange({ conversationId: conversation.id });
    return conversation;
  }

  async createGroup(userId: string, name: string, memberIds: string[]) {
    const allMemberIds = [...new Set([userId, ...memberIds])];
    const maxGroupMembers = await this.getMaxGroupMembers();
    if (allMemberIds.length < 2 || allMemberIds.length > maxGroupMembers) {
      throw new InvalidConversationError();
    }

    const activeUsers = await this.db.user.findMany({
      where: {
        id: { in: allMemberIds },
        accountStatus: AccountStatus.ACTIVE,
        role: { not: UserRole.ADMIN },
      },
      select: { id: true },
    });
    if (activeUsers.length !== allMemberIds.length) throw new ConversationNotFoundError();

    const conversation = await this.db.conversation.create({
      data: {
        type: ConversationType.GROUP,
        name: name.trim(),
        createdById: userId,
        members: {
          create: allMemberIds.map((memberId) => ({
            userId: memberId,
            role: memberId === userId ? ConversationRole.ADMIN : ConversationRole.MEMBER,
          })),
        },
      },
      include: {
        members: {
          where: { leftAt: null },
          include: { user: { select: { id: true, username: true } } },
        },
      },
    });
    publishConversationChange({ conversationId: conversation.id });
    return conversation;
  }

  async listForUser(userId: string) {
  const memberships = await this.db.conversationMember.findMany({
    where: { userId, leftAt: null },
    include: {
      conversation: {
        include: {
          members: {
            where: { leftAt: null },
            include: { user: { select: { id: true, username: true } } },
          },
          messages: {
            take: 1,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            include: { sender: { select: { id: true, username: true } } },
          },
        },
      },
    },
    orderBy: { joinedAt: "desc" },
  });

  const unreadGroups = await this.db.messageReceipt.groupBy({
    by: ["conversationId"],
    where: {
      userId,
      readAt: null,
      message: { senderId: { not: userId } },
    },
    _count: { _all: true },
  });

  const unreadCounts = new Map(
    unreadGroups.map((group) => [group.conversationId, group._count._all]),
  );

  return memberships.map(({ conversation, role }) => {
    const otherMember = conversation.members.find((member) => member.userId !== userId);
    const lastMessage = conversation.messages[0];

    return {
      id: conversation.id,
      type: conversation.type,
      name: conversation.type === ConversationType.GROUP
        ? conversation.name ?? "Group"
        : otherMember?.user.username ?? "Deleted account",
      otherUserId: conversation.type === ConversationType.DIRECT
        ? otherMember?.userId ?? null
        : null,
      memberCount: conversation.members.length,
      role,
      updatedAt: conversation.updatedAt,
      unread: unreadCounts.get(conversation.id) ?? 0,
      lastMessage: lastMessage
        ? {
            id: lastMessage.id,
            content: lastMessage.content,
            sentAt: lastMessage.createdAt,
            sender: lastMessage.sender?.username ?? "Deleted account",
          }
        : null,
    };
  });
}
  async getMessages(userId: string, conversationId: string, before?: string, limit = DEFAULT_MESSAGE_PAGE_SIZE) {
    await this.requireActiveMember(userId, conversationId);

    const pageSize = Math.max(1, Math.min(limit, DEFAULT_MESSAGE_PAGE_SIZE));
    let cursor: { createdAt: Date; id: string } | undefined;
    if (before) {
      cursor = await this.db.message.findFirst({
        where: { id: before, conversationId },
        select: { id: true, createdAt: true },
      }) ?? undefined;
      if (!cursor) throw new InvalidConversationError();
    }

    const messages = await this.db.message.findMany({
      where: {
        conversationId,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      take: pageSize + 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        sender: { select: { id: true, username: true } },
        receipts: {
          include: {
            member: {
              include: {
                user: { select: { privacy: { select: { readReceipts: true } } } },
              },
            },
          },
        },
      },
    });
    const hasMore = messages.length > pageSize;

    return {
      messages: messages.slice(0, pageSize).reverse().map((message) => {
        const visibleReceipts = message.receipts.filter(
          (receipt) => receipt.member.user.privacy?.readReceipts,
        );
        const allRecipientsRead =
          message.receipts.length > 0 &&
          visibleReceipts.length === message.receipts.length &&
          visibleReceipts.every((receipt) => receipt.readAt);
        const allRecipientsDelivered =
          message.receipts.length > 0 && message.receipts.every((receipt) => receipt.deliveredAt);

        return {
          id: message.id,
          conversationId: message.conversationId,
          senderId: message.senderId,
          sender: message.sender?.username ?? "Deleted account",
          content: message.content,
          sentAt: message.createdAt,
          own: message.senderId === userId,
          ...(message.senderId === userId
            ? {
                status: allRecipientsRead
                  ? "read"
                  : allRecipientsDelivered
                    ? "delivered"
                    : "sent",
              }
            : {}),
        };
      }),
      hasMore,
    };
  }

  async getConversationForJoin(userId: string, conversationId: string) {
    await this.requireActiveMember(userId, conversationId);
    return this.db.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true, type: true },
    });
  }

  async getConversationDetails(userId: string, conversationId: string) {
    await this.requireActiveMember(userId, conversationId);
    return this.db.conversation.findUnique({
      where: { id: conversationId },
      include: {
        members: {
          where: { leftAt: null },
          include: { user: { select: { id: true, username: true } } },
          orderBy: { joinedAt: "asc" },
        },
      },
    });
  }

  async getActiveMemberIds(conversationId: string) {
    const members = await this.db.conversationMember.findMany({
      where: { conversationId, leftAt: null },
      select: { userId: true },
    });
    return members.map(({ userId }) => userId);
  }

  async getActivePeerIds(userId: string) {
    const memberships = await this.db.conversationMember.findMany({
      where: { userId, leftAt: null },
      select: {
        conversation: {
          select: {
            members: {
              where: { leftAt: null, userId: { not: userId } },
              select: { userId: true },
            },
          },
        },
      },
    });
    return [...new Set(memberships.flatMap(({ conversation }) =>
      conversation.members.map(({ userId: peerId }) => peerId),
    ))];
  }

  async sendMessage(userId: string, input: { conversationId: string; clientMessageId: string; content: string }) {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.requireActiveMember(userId, input.conversationId, tx);
        const recipients = await tx.conversationMember.findMany({
          where: { conversationId: input.conversationId, leftAt: null, userId: { not: userId } },
          select: { userId: true },
        });
        const message = await tx.message.create({
          data: {
            conversationId: input.conversationId,
            senderId: userId,
            clientMessageId: input.clientMessageId,
            content: input.content,
          },
          include: { sender: { select: { id: true, username: true } } },
        });
        if (recipients.length) {
          await tx.messageReceipt.createMany({
            data: recipients.map(({ userId: recipientId }) => ({
              conversationId: input.conversationId,
              messageId: message.id,
              userId: recipientId,
            })),
          });
        }
        await tx.conversation.update({
          where: { id: input.conversationId },
          data: { updatedAt: message.createdAt },
        });
        return { message, created: true };
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
        throw error;
      }

      await this.requireActiveMember(userId, input.conversationId);
      const existing = await this.db.message.findUnique({
        where: {
          senderId_clientMessageId: {
            senderId: userId,
            clientMessageId: input.clientMessageId,
          },
        },
        include: { sender: { select: { id: true, username: true } } },
      });
      if (!existing || existing.conversationId !== input.conversationId) throw error;
      return { message: existing, created: false };
    }
  }

  async markDelivered(userId: string, messageId: string) {
    const receipt = await this.db.messageReceipt.findUnique({
      where: { messageId_userId: { messageId, userId } },
      include: { message: { select: { senderId: true, conversationId: true } } },
    });
    if (!receipt) throw new ConversationNotFoundError();
    await this.requireActiveMember(userId, receipt.conversationId);

    const now = new Date();
    await this.db.messageReceipt.updateMany({
      where: { messageId, userId, deliveredAt: null },
      data: { deliveredAt: now },
    });
    return {
      messageId,
      conversationId: receipt.conversationId,
      senderId: receipt.message.senderId,
      deliveredAt: receipt.deliveredAt ?? now,
    };
  }

  async markRead(userId: string, messageId: string) {
    const receipt = await this.db.messageReceipt.findUnique({
      where: { messageId_userId: { messageId, userId } },
      include: {
        message: { select: { senderId: true, conversationId: true } },
        member: { include: { user: { select: { privacy: { select: { readReceipts: true } } } } } },
      },
    });
    if (!receipt) throw new ConversationNotFoundError();
    await this.requireActiveMember(userId, receipt.conversationId);

    const now = new Date();
    const readReceiptsEnabled = receipt.member.user.privacy?.readReceipts ?? false;
    await this.db.messageReceipt.updateMany({
      where: { messageId, userId, readAt: null },
      data: {
        deliveredAt: receipt.deliveredAt ?? now,
        readAt: now,
      },
    });
    return {
      messageId,
      conversationId: receipt.conversationId,
      senderId: receipt.message.senderId,
      readAt: readReceiptsEnabled ? receipt.readAt ?? now : null,
    };
  }

  async addGroupMember(actorId: string, conversationId: string, userId: string) {
    const maxGroupMembers = await this.getMaxGroupMembers();
    await this.withSerializableTransaction(async (tx) => {
      await this.requireGroupAdmin(actorId, conversationId, tx);
      const user = await tx.user.findFirst({
        where: { id: userId, accountStatus: AccountStatus.ACTIVE, role: { not: UserRole.ADMIN } },
        select: { id: true },
      });
      if (!user) throw new ConversationNotFoundError();

      const activeMemberCount = await tx.conversationMember.count({
        where: { conversationId, leftAt: null },
      });
      if (activeMemberCount >= maxGroupMembers) throw new GroupMemberLimitError();

      const existing = await tx.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId } },
      });
      if (existing && !existing.leftAt) throw new InvalidConversationError();
      if (existing) {
        await tx.conversationMember.update({
          where: { conversationId_userId: { conversationId, userId } },
          data: { leftAt: null, joinedAt: new Date(), role: ConversationRole.MEMBER },
        });
      } else {
        await tx.conversationMember.create({
          data: { conversationId, userId, role: ConversationRole.MEMBER },
        });
      }
    });
    publishConversationChange({ conversationId });
  }

  async removeGroupMember(actorId: string, conversationId: string, userId: string) {
    if (actorId === userId) throw new InvalidConversationError();
    await this.withSerializableTransaction(async (tx) => {
      await this.requireGroupAdmin(actorId, conversationId, tx);
      const target = await tx.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId } },
      });
      if (!target || target.leftAt) throw new ConversationNotFoundError();
      await this.protectLastAdmin(target, conversationId, tx);
      await tx.conversationMember.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { leftAt: new Date() },
      });
    });
    publishConversationChange({ conversationId, removedUserId: userId });
  }

  async setGroupMemberRole(
    actorId: string,
    conversationId: string,
    userId: string,
    role: ConversationRole,
  ) {
    await this.withSerializableTransaction(async (tx) => {
      await this.requireGroupAdmin(actorId, conversationId, tx);
      const target = await tx.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId } },
      });
      if (!target || target.leftAt) throw new ConversationNotFoundError();
      if (target.role === role) return;
      if (target.role === ConversationRole.ADMIN && role === ConversationRole.MEMBER) {
        await this.protectLastAdmin(target, conversationId, tx);
      }
      await tx.conversationMember.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { role },
      });
    });
    publishConversationChange({ conversationId });
  }

  async leaveGroup(userId: string, conversationId: string) {
    await this.withSerializableTransaction(async (tx) => {
      const conversation = await tx.conversation.findUnique({
        where: { id: conversationId },
        select: { type: true },
      });
      if (!conversation) throw new ConversationNotFoundError();
      if (conversation.type !== ConversationType.GROUP) throw new InvalidConversationError();

      const member = await tx.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId } },
      });
      if (!member || member.leftAt) throw new ConversationNotFoundError();
      await this.protectLastAdmin(member, conversationId, tx);
      await tx.conversationMember.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { leftAt: new Date() },
      });
    });
    publishConversationChange({ conversationId, removedUserId: userId });
  }

  private async requireActiveMember(userId: string, conversationId: string, db: Prisma.TransactionClient | PrismaClient = this.db) {
    const member = await db.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { leftAt: true },
    });
    if (!member || member.leftAt) throw new ConversationNotFoundError();
    return member;
  }

  private async requireGroupAdmin(actorId: string, conversationId: string, db: Prisma.TransactionClient) {
    const conversation = await db.conversation.findUnique({
      where: { id: conversationId },
      select: { type: true },
    });
    if (!conversation) throw new ConversationNotFoundError();
    if (conversation.type !== ConversationType.GROUP) throw new InvalidConversationError();

    const actor = await db.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId: actorId } },
      select: { role: true, leftAt: true },
    });
    if (!actor || actor.leftAt) throw new ConversationNotFoundError();
    if (actor.role !== ConversationRole.ADMIN) throw new ConversationForbiddenError();
  }

  private async protectLastAdmin(member: { role: ConversationRole; leftAt: Date | null }, conversationId: string, db: Prisma.TransactionClient) {
    if (member.role !== ConversationRole.ADMIN || member.leftAt) return;
    const admins = await db.conversationMember.count({
      where: { conversationId, role: ConversationRole.ADMIN, leftAt: null },
    });
    if (admins <= 1) throw new LastGroupAdminError();
  }

  private async withSerializableTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ConversationConflictError();
      }
      throw error;
    }
  }
}
