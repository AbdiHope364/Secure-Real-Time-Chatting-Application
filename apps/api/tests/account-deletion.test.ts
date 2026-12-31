import type { PrismaClient } from "@prisma/client";
import { describe, expect, test, vi } from "vitest";
import { AccountDeletionFinalizer } from "../src/modules/auth/account-deletion.service";

describe("AccountDeletionFinalizer", () => {
  test("claims a due account, deletes personal records, and creates a username reservation", async () => {
    let claimId: string | undefined;
    const claim = vi.fn().mockImplementation(async ({ data }) => {
      claimId = data.deletionFinalizationClaimId;
      return { count: 1 };
    });
    const reserveUsername = vi.fn().mockResolvedValue({});
    const deleteSessions = vi.fn().mockResolvedValue({ count: 1 });
    const deleteResetTokens = vi.fn().mockResolvedValue({ count: 1 });
    const deleteConversations = vi.fn().mockResolvedValue({ count: 1 });
    const deleteProfile = vi.fn().mockResolvedValue({ count: 1 });
    const deletePrivacy = vi.fn().mockResolvedValue({ count: 1 });
    const deleteUser = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (operation) => operation({
      usernameReservation: { upsert: reserveUsername },
      session: { deleteMany: deleteSessions },
      passwordResetToken: { deleteMany: deleteResetTokens },
      conversation: { deleteMany: deleteConversations },
      profile: { deleteMany: deleteProfile },
      privacySetting: { deleteMany: deletePrivacy },
      user: {
        findFirst: vi.fn().mockImplementation(async () => ({ usernameNormalized: "alice" })),
        deleteMany: deleteUser,
      },
    }));
    const db = {
      user: {
        findMany: vi.fn().mockResolvedValue([{ id: "user-1", accountStatus: "PENDING_DELETION" }]),
        updateMany: claim,
        findUnique: vi.fn().mockResolvedValue({
          accountStatus: "FINALIZING",
          get deletionFinalizationClaimId() { return claimId; },
          usernameNormalized: "alice",
          profile: null,
        }),
      },
      $transaction: transaction,
    };
    const now = new Date("2027-01-15T12:00:00.000Z");

    const finalizationStartedAt = Date.now();
    await expect(new AccountDeletionFinalizer(db as unknown as PrismaClient).finalizeDueAccounts(now)).resolves.toEqual({ claimed: 1, finalized: 1, failed: 0 });
    expect(claim).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "user-1", accountStatus: "PENDING_DELETION" }),
      data: expect.objectContaining({ accountStatus: "FINALIZING" }),
    }));
    const [reservationCall] = reserveUsername.mock.calls;
    expect(reservationCall).toBeDefined();
    if (!reservationCall) throw new Error("Expected username reservation to be upserted");
    const reservation = reservationCall[0];
    expect(reservation.where).toEqual({ usernameNormalized: "alice" });
    expect(reservation.create.usernameNormalized).toBe("alice");
    expect(reservation.create.expiresAt.getTime()).toBeGreaterThanOrEqual(finalizationStartedAt + 90 * 24 * 60 * 60 * 1000);
    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteResetTokens).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteConversations).toHaveBeenCalledWith({ where: { participants: { some: { userId: "user-1" } } } });
    expect(deleteProfile).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deletePrivacy).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteUser).toHaveBeenCalledWith({ where: expect.objectContaining({ id: "user-1", accountStatus: "FINALIZING", deletionFinalizationClaimId: expect.any(String) }) });
  });

  test("does nothing when no account is due for finalization", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const finalizer = new AccountDeletionFinalizer({ user: { findMany } } as unknown as PrismaClient);
    await expect(finalizer.finalizeDueAccounts()).resolves.toEqual({ claimed: 0, finalized: 0, failed: 0 });
  });

  test("reclaims a stale finalization claim without selecting future pending deletions", async () => {
    const now = new Date("2027-01-15T12:00:00.000Z");
    const findMany = vi.fn().mockResolvedValue([]);
    const finalizer = new AccountDeletionFinalizer({ user: { findMany } } as unknown as PrismaClient);

    await finalizer.finalizeDueAccounts(now);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        OR: [
          { accountStatus: "PENDING_DELETION", deletionDueAt: { lte: now } },
          { accountStatus: "FINALIZING", deletionFinalizationStartedAt: { lte: new Date("2027-01-15T11:45:00.000Z") } },
        ],
      },
    }));
  });

  test("rejects permanent deletion from a worker whose claim was superseded", async () => {
    const deleteUser = vi.fn().mockResolvedValue({ count: 0 });
    const transaction = vi.fn(async (operation) => operation({
      user: {
        findFirst: vi.fn().mockResolvedValue({ usernameNormalized: "alice" }),
        deleteMany: deleteUser,
      },
      usernameReservation: { upsert: vi.fn() },
      session: { deleteMany: vi.fn() },
      passwordResetToken: { deleteMany: vi.fn() },
      conversation: { deleteMany: vi.fn() },
      profile: { deleteMany: vi.fn() },
      privacySetting: { deleteMany: vi.fn() },
    }));
    const finalizer = new AccountDeletionFinalizer({
      user: {
        findUnique: vi.fn().mockResolvedValue({
          accountStatus: "FINALIZING",
          deletionFinalizationClaimId: "worker-a-claim",
          usernameNormalized: "alice",
          profile: null,
        }),
      },
      $transaction: transaction,
    } as unknown as PrismaClient);

    await expect((finalizer as never as { finalizeClaimedAccount(id: string, claimId: string): Promise<void> }).finalizeClaimedAccount("user-1", "worker-a-claim")).rejects.toThrow("Account deletion claim was lost");
    expect(deleteUser).toHaveBeenCalledWith({
      where: { id: "user-1", accountStatus: "FINALIZING", deletionFinalizationClaimId: "worker-a-claim" },
    });
  });
});
