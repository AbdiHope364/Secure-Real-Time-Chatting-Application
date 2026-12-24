import type { PrismaClient } from "@prisma/client";
import { describe, expect, test, vi } from "vitest";
import { AccountDeletionFinalizer } from "../src/modules/auth/account-deletion.service";

describe("AccountDeletionFinalizer", () => {
  test("claims a due account, deletes personal records, and creates a username reservation", async () => {
    const claim = vi.fn().mockResolvedValue({ count: 1 });
    const reserveUsername = vi.fn().mockResolvedValue({});
    const deleteSessions = vi.fn().mockResolvedValue({ count: 1 });
    const deleteResetTokens = vi.fn().mockResolvedValue({ count: 1 });
    const deleteProfile = vi.fn().mockResolvedValue({ count: 1 });
    const deletePrivacy = vi.fn().mockResolvedValue({ count: 1 });
    const deleteUser = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (operation) => operation({
      usernameReservation: { upsert: reserveUsername },
      session: { deleteMany: deleteSessions },
      passwordResetToken: { deleteMany: deleteResetTokens },
      profile: { deleteMany: deleteProfile },
      privacySetting: { deleteMany: deletePrivacy },
      user: { deleteMany: deleteUser },
    }));
    const db = {
      user: {
        findMany: vi.fn().mockResolvedValue([{ id: "user-1", accountStatus: "PENDING_DELETION" }]),
        updateMany: claim,
        findUnique: vi.fn().mockResolvedValue({
          accountStatus: "FINALIZING",
          usernameNormalized: "alice",
          profile: null,
        }),
      },
      $transaction: transaction,
    };
    const now = new Date("2027-01-15T12:00:00.000Z");

    await expect(new AccountDeletionFinalizer(db as unknown as PrismaClient).finalizeDueAccounts(now)).resolves.toEqual({ claimed: 1, finalized: 1, failed: 0 });
    expect(claim).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "user-1", accountStatus: "PENDING_DELETION" }),
      data: expect.objectContaining({ accountStatus: "FINALIZING" }),
    }));
    expect(reserveUsername).toHaveBeenCalledWith(expect.objectContaining({
      where: { usernameNormalized: "alice" },
      create: expect.objectContaining({ usernameNormalized: "alice", expiresAt: new Date("2027-04-15T12:00:00.000Z") }),
    }));
    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteResetTokens).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteProfile).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deletePrivacy).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(deleteUser).toHaveBeenCalledWith({ where: { id: "user-1", accountStatus: "FINALIZING" } });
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
});
