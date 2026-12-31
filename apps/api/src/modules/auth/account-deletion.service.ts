import { AccountStatus, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { deleteAvatarFile } from "../users/avatar.service";
import { USERNAME_RESERVATION_DAYS } from "./auth.service";

const FINALIZATION_CLAIM_LEASE_MINUTES = 15;
const FINALIZATION_BATCH_SIZE = 50;

export type AccountDeletionFinalizationResult = {
  claimed: number;
  finalized: number;
  failed: number;
};

export class AccountDeletionFinalizer {
  constructor(private readonly db: PrismaClient) {}

  async finalizeDueAccounts(now = new Date()): Promise<AccountDeletionFinalizationResult> {
    const staleClaimBefore = new Date(now.getTime() - FINALIZATION_CLAIM_LEASE_MINUTES * 60 * 1000);
    const candidates = await this.db.user.findMany({
      where: {
        OR: [
          { accountStatus: AccountStatus.PENDING_DELETION, deletionDueAt: { lte: now } },
          { accountStatus: AccountStatus.FINALIZING, deletionFinalizationStartedAt: { lte: staleClaimBefore } },
        ],
      },
      select: { id: true, accountStatus: true },
      take: FINALIZATION_BATCH_SIZE,
    });

    const result: AccountDeletionFinalizationResult = { claimed: 0, finalized: 0, failed: 0 };
    for (const candidate of candidates) {
      const claimId = await this.claim(candidate.id, candidate.accountStatus, now, staleClaimBefore);
      if (!claimId) continue;
      result.claimed += 1;

      try {
        await this.finalizeClaimedAccount(candidate.id, claimId);
        result.finalized += 1;
      } catch {
        // Do not log account identifiers, email addresses, or avatar paths.
        // The persisted FINALIZING claim permits a later retry after its lease.
        console.error("SECURITY: account deletion finalization failed");
        result.failed += 1;
      }
    }
    return result;
  }

  private async claim(id: string, status: AccountStatus, now: Date, staleClaimBefore: Date): Promise<string | null> {
    const claimId = randomUUID();
    const where = status === AccountStatus.PENDING_DELETION
      ? { id, accountStatus: AccountStatus.PENDING_DELETION, deletionDueAt: { lte: now } }
      : { id, accountStatus: AccountStatus.FINALIZING, deletionFinalizationStartedAt: { lte: staleClaimBefore } };
    const claim = await this.db.user.updateMany({
      where,
      data: { accountStatus: AccountStatus.FINALIZING, deletionFinalizationStartedAt: now, deletionFinalizationClaimId: claimId },
    });
    return claim.count === 1 ? claimId : null;
  }

  private async finalizeClaimedAccount(id: string, claimId: string): Promise<void> {
    const user = await this.db.user.findUnique({
      where: { id },
      select: {
        accountStatus: true,
        deletionFinalizationClaimId: true,
        usernameNormalized: true,
        profile: { select: { avatarFile: true } },
      },
    });
    if (!user || user.accountStatus !== AccountStatus.FINALIZING || user.deletionFinalizationClaimId !== claimId) return;

    await deleteAvatarFile(user.profile?.avatarFile);

    await this.db.$transaction(async (tx) => {
      // This fence prevents a worker whose lease was superseded from
      // committing permanent deletion after another worker has reclaimed it.
      const ownership = await tx.user.findFirst({
        where: { id, accountStatus: AccountStatus.FINALIZING, deletionFinalizationClaimId: claimId },
        select: { usernameNormalized: true },
      });
      if (!ownership) throw new Error("Account deletion claim was lost");

      const finalizedAt = new Date();
      const usernameReservationExpiresAt = new Date(finalizedAt.getTime() + USERNAME_RESERVATION_DAYS * 24 * 60 * 60 * 1000);
      await tx.usernameReservation.upsert({
        where: { usernameNormalized: ownership.usernameNormalized },
        create: { usernameNormalized: ownership.usernameNormalized, expiresAt: usernameReservationExpiresAt },
        update: { expiresAt: usernameReservationExpiresAt },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      await tx.conversation.deleteMany({ where: { participants: { some: { userId: id } } } });
      await tx.profile.deleteMany({ where: { userId: id } });
      await tx.privacySetting.deleteMany({ where: { userId: id } });
      const deleted = await tx.user.deleteMany({ where: { id, accountStatus: AccountStatus.FINALIZING, deletionFinalizationClaimId: claimId } });
      if (deleted.count !== 1) throw new Error("Account deletion claim was lost");
    });
  }
}
