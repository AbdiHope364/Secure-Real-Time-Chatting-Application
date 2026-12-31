import { ConversationRole, ConversationType, Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, test, vi } from "vitest";
import {
  ConversationsService,
  GroupMemberLimitError,
  LastGroupAdminError,
} from "../src/modules/conversations/conversations.service";

function makeGroupTransactionDb(
  members: Record<string, { role: ConversationRole; leftAt: Date | null }>,
  adminCount: number,
) {
  const tx = {
    conversation: {
      findUnique: vi.fn().mockResolvedValue({ type: ConversationType.GROUP }),
    },
    conversationMember: {
      findUnique: vi.fn(({ where }: { where: { conversationId_userId: { userId: string } } }) =>
        Promise.resolve(members[where.conversationId_userId.userId] ?? null),
      ),
      count: vi.fn().mockResolvedValue(adminCount),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const db = {
    $transaction: vi.fn((operation: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      operation(tx as unknown as Prisma.TransactionClient),
    ),
  };
  return { db, tx };
}

describe("group role management", () => {
  test("prevents demoting the last active administrator", async () => {
    const { db, tx } = makeGroupTransactionDb({
      admin: { role: ConversationRole.ADMIN, leftAt: null },
      member: { role: ConversationRole.ADMIN, leftAt: null },
    }, 1);
    const service = new ConversationsService(db as unknown as PrismaClient);

    await expect(
      service.setGroupMemberRole("admin", "group", "member", ConversationRole.MEMBER),
    ).rejects.toBeInstanceOf(LastGroupAdminError);
    expect(tx.conversationMember.update).not.toHaveBeenCalled();
  });

  test("promotes an active member when an administrator changes their role", async () => {
    const { db, tx } = makeGroupTransactionDb({
      admin: { role: ConversationRole.ADMIN, leftAt: null },
      member: { role: ConversationRole.MEMBER, leftAt: null },
    }, 1);
    const service = new ConversationsService(db as unknown as PrismaClient);

    await service.setGroupMemberRole("admin", "group", "member", ConversationRole.ADMIN);

    expect(tx.conversationMember.update).toHaveBeenCalledWith({
      where: { conversationId_userId: { conversationId: "group", userId: "member" } },
      data: { role: ConversationRole.ADMIN },
    });
  });
});

test("does not add members beyond the group limit", async () => {
  const tx = {
    conversation: {
      findUnique: vi.fn().mockResolvedValue({ type: ConversationType.GROUP }),
    },
    conversationMember: {
      findUnique: vi.fn().mockResolvedValue({ role: ConversationRole.ADMIN, leftAt: null }),
      count: vi.fn().mockResolvedValue(50),
      create: vi.fn(),
      update: vi.fn(),
    },
    user: { findFirst: vi.fn().mockResolvedValue({ id: "new-member" }) },
  };
  const db = {
    $transaction: vi.fn((operation: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      operation(tx as unknown as Prisma.TransactionClient),
    ),
  };
  const service = new ConversationsService(db as unknown as PrismaClient);

  await expect(service.addGroupMember("admin", "group", "new-member"))
    .rejects.toBeInstanceOf(GroupMemberLimitError);
  expect(tx.conversationMember.create).not.toHaveBeenCalled();
});

test("does not report every group recipient as read when one hides read receipts", async () => {
  const db = {
    conversationMember: {
      findUnique: vi.fn().mockResolvedValue({ leftAt: null }),
    },
    message: {
      findMany: vi.fn().mockResolvedValue([{
        id: "message",
        conversationId: "group",
        senderId: "sender",
        sender: { username: "sender" },
        content: "hello",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        receipts: [
          { deliveredAt: new Date(), readAt: new Date(), member: { user: { privacy: { readReceipts: true } } } },
          { deliveredAt: null, readAt: new Date(), member: { user: { privacy: { readReceipts: false } } } },
        ],
      }]),
    },
  };
  const service = new ConversationsService(db as unknown as PrismaClient);

  const result = await service.getMessages("sender", "group");

  expect(result.messages[0]?.status).toBe("sent");
});
