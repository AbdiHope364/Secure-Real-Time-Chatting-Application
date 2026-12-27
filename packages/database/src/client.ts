import { PrismaClient } from "@prisma/client";

export { Prisma, type PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * The client connects lazily, on its first query. Importing this module never
 * creates a database or attempts a connection.
 */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}
