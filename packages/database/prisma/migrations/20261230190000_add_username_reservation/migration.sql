CREATE TABLE "UsernameReservation" (
    "usernameNormalized" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsernameReservation_pkey" PRIMARY KEY ("usernameNormalized")
);

CREATE INDEX "UsernameReservation_expiresAt_idx"
ON "UsernameReservation"("expiresAt");
