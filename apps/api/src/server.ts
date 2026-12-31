import { createServer } from "node:http";
import { createApp } from "./app";
import { createAuthService } from "./app";
import { env } from "./config/env";
import { disconnectDatabase, prisma } from "@securechat/database";
import { ConversationsService } from "./modules/conversations/conversations.service";
import { attachSocketServer } from "./socket/socket-server";

const authService = createAuthService();
const app = createApp(authService);
const server = createServer(app);
const realtime = attachSocketServer(
  server,
  authService,
  new ConversationsService(prisma),
);

server.listen(env.PORT, () => {
  console.info(`SecureChat API listening on port ${env.PORT}`);
});

async function shutdown(signal: string) {
  console.info(`${signal} received; shutting down`);
  await realtime.close();
  await disconnectDatabase();
}

process.once("SIGINT", () => {
  void shutdown("SIGINT").catch(() => {
    console.error("SECURITY: API shutdown failed");
    process.exitCode = 1;
  });
});
process.once("SIGTERM", () => {
  void shutdown("SIGTERM").catch(() => {
    console.error("SECURITY: API shutdown failed");
    process.exitCode = 1;
  });
});