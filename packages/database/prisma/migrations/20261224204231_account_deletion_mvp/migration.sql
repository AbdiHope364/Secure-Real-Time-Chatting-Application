-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'PENDING_DELETION', 'FINALIZING');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "deletionDueAt" TIMESTAMP(3),
ADD COLUMN     "deletionFinalizationStartedAt" TIMESTAMP(3),
ADD COLUMN     "deletionRequestedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "UsernameReservation" (
    "usernameNormalized" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsernameReservation_pkey" PRIMARY KEY ("usernameNormalized")
);

-- CreateIndex
CREATE INDEX "UsernameReservation_expiresAt_idx" ON "UsernameReservation"("expiresAt");

-- CreateIndex
CREATE INDEX "User_accountStatus_deletionDueAt_idx" ON "User"("accountStatus", "deletionDueAt");
