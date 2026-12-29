import { PrismaClient, type UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const DEFAULT_PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "SecureChat123!";

interface SeedUser {
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
}

const SEED_USERS: SeedUser[] = [
  {
    email: "admin@securechat.local",
    username: "admin",
    displayName: "Admin User",
    role: "ADMIN",
  },
  {
    email: "mod@securechat.local",
    username: "moderator",
    displayName: "Mod User",
    role: "MODERATOR",
  },
  {
    email: "alice@securechat.local",
    username: "alice",
    displayName: "Alice",
    role: "USER",
  },
  {
    email: "bob@securechat.local",
    username: "bob",
    displayName: "Bob",
    role: "USER",
  },
];

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run dev seed script in production");
  }

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 12);
  const usersByUsername = new Map<string, string>();

  for (const entry of SEED_USERS) {
    const user = await prisma.user.upsert({
      where: { email: entry.email },
      update: {},
      create: {
        email: entry.email,
        username: entry.username,
        displayName: entry.displayName,
        role: entry.role,
        passwordHash,
      },
      select: { id: true, username: true },
    });
    usersByUsername.set(user.username, user.id);
    console.log(`Seeded @${user.username} (${entry.email}, ${entry.role})`);
  }

  const aliceId = usersByUsername.get("alice");
  const bobId = usersByUsername.get("bob");

  if (aliceId && bobId) {
    const existingConversation = await prisma.conversation.findFirst({
      where: {
        isGroup: false,
        AND: [
          { members: { some: { userId: aliceId } } },
          { members: { some: { userId: bobId } } },
        ],
      },
      select: { id: true },
    });

    if (!existingConversation) {
      await prisma.conversation.create({
        data: {
          isGroup: false,
          members: {
            create: [
              { userId: aliceId, role: "OWNER" },
              { userId: bobId, role: "MEMBER" },
            ],
          },
          messages: {
            create: [
              { senderId: aliceId, content: "Hey Bob! Welcome to SecureChat." },
              { senderId: bobId, content: "Hi Alice! Real-time messaging looks great." },
            ],
          },
        },
      });
      console.log("Created sample direct conversation between @alice and @bob");
    } else {
      console.log("Sample conversation between @alice and @bob already exists");
    }
  }

  console.log("Seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
