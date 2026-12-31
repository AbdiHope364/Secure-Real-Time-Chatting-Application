import { ConversationRole, ConversationType, Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, test, vi } from "vitest";
import {
  ConversationForbiddenError,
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
  test("rejects role changes from non-administrators", async () => {
    const { db, tx } = makeGroupTransactionDb({
      member: { role: ConversationRole.MEMBER, leftAt: null },
      other: { role: ConversationRole.MEMBER, leftAt: null },
    }, 0);
    const service = new ConversationsService(db as unknown as PrismaClient);

    await expect(
      service.setGroupMemberRole("member", "group", "other", ConversationRole.ADMIN),
    ).rejects.toBeInstanceOf(ConversationForbiddenError);
    expect(tx.conversationMember.update).not.toHaveBeenCalled();
  });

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

describe("message persistence and receipts", () => {
  test("persists each message and its per-recipient receipts once across an idempotent retry", async () => {
    const message = {
      id: "message",
      conversationId: "group",
      senderId: "sender",
      clientMessageId: "2fd7994b-3267-4c50-8f6b-008449ae3ba4",
      content: "hello",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      sender: { username: "sender" },
    };
    const duplicateError = new Prisma.PrismaClientKnownRequestError("Unique constraint", {
      code: "P2002",
      clientVersion: "test",
    });
    const tx = {
      conversationMember: {
        findUnique: vi.fn().mockResolvedValue({ leftAt: null }),
        findMany: vi.fn().mockResolvedValue([{ userId: "recipient" }]),
      },
      message: {
        create: vi.fn()
          .mockResolvedValueOnce(message)
          .mockRejectedValueOnce(duplicateError),
      },
      messageReceipt: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      conversation: { update: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      $transaction: vi.fn((operation: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        operation(tx as unknown as Prisma.TransactionClient),
      ),
      conversationMember: { findUnique: vi.fn().mockResolvedValue({ leftAt: null }) },
      message: { findUnique: vi.fn().mockResolvedValue(message) },
    };
    const service = new ConversationsService(db as unknown as PrismaClient);
    const input = {
      conversationId: "group",
      clientMessageId: message.clientMessageId,
      content: message.content,
    };

    const first = await service.sendMessage("sender", input);
    const retry = await service.sendMessage("sender", input);

    expect(first.created).toBe(true);
    expect(retry).toEqual({ message, created: false });
    expect(tx.messageReceipt.createMany).toHaveBeenCalledTimes(1);
    expect(tx.messageReceipt.createMany).toHaveBeenCalledWith({
      data: [{
        conversationId: "group",
        messageId: "message",
        userId: "recipient",
      }],
    });
    expect(db.message.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        senderId_clientMessageId: {
          senderId: "sender",
          clientMessageId: message.clientMessageId,
        },
      },
    }));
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

  test("records delivery but not read when the recipient disables read receipts", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      conversationMember: {
        findUnique: vi.fn().mockResolvedValue({ leftAt: null }),
      },
      messageReceipt: {
        findUnique: vi.fn().mockResolvedValue({
          deliveredAt: null,
          conversationId: "group",
          message: { senderId: "sender", conversationId: "group" },
          member: { user: { privacy: { readReceipts: false } } },
        }),
        updateMany,
      },
    };
    const service = new ConversationsService(db as unknown as PrismaClient);

    await expect(service.markRead("recipient", "message")).resolves.toMatchObject({ readAt: null });

    const update = updateMany.mock.calls[0]?.[0];
    expect(update?.data).toHaveProperty("deliveredAt");
    expect(update?.data).not.toHaveProperty("readAt");
  });
});
