import "../config/env";
import { AccountStatus, UserRole } from "@prisma/client";
import { disconnectDatabase, prisma } from "@securechat/database";
import { AuditService } from "../modules/audit/audit.service";
import { normalizeIdentifier } from "../modules/auth/auth.service";

async function main() {
  const identifier = process.argv[2]?.trim();
  if (!identifier) {
    console.error("Usage: pnpm --filter @securechat/api run promote-admin -- <email-or-username>");
    process.exitCode = 1;
    return;
  }

  const normalized = normalizeIdentifier(identifier);
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ emailNormalized: normalized }, { usernameNormalized: normalized }],
    },
    select: { id: true, username: true, role: true, accountStatus: true },
  });

  if (!user) {
    console.error("No matching user account found.");
    process.exitCode = 1;
    return;
  }

  if (user.accountStatus !== AccountStatus.ACTIVE) {
    console.error(`Cannot promote account @${user.username} with status ${user.accountStatus}.`);
    process.exitCode = 1;
    return;
  }

  if (user.role === UserRole.ADMIN) {
    console.info(`@${user.username} is already an administrator.`);
    return;
  }

  const audit = new AuditService(prisma);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { role: UserRole.ADMIN },
    });
    await audit.record(
      {
        actorId: user.id,
        actorUsername: "cli-bootstrap",
        action: "ADMIN_BOOTSTRAPPED",
        targetType: "USER",
        targetId: user.id,
        summary: `Promoted @${user.username} to ADMIN via CLI bootstrap`,
        metadata: { previousRole: user.role, nextRole: UserRole.ADMIN },
      },
      tx,
    );
  });

  console.info(`Promoted @${user.username} to ADMIN.`);
}

void main()
  .catch((error) => {
    console.error("Failed to promote administrator:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
