import "../config/env";
import { disconnectDatabase, prisma } from "@securechat/database";
import { AccountDeletionFinalizer } from "../modules/auth/account-deletion.service";

async function main() {
  const result = await new AccountDeletionFinalizer(prisma).finalizeDueAccounts();
  console.info(`Account deletion finalizer: ${result.finalized} finalized, ${result.failed} failed`);
}

void main()
  .catch(() => {
    console.error("SECURITY: account deletion finalizer could not complete");
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
