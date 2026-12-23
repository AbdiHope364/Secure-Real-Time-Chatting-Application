import { createApp } from "./app";
import { env } from "./config/env";
import { disconnectDatabase } from "@securechat/database";

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.info(`SecureChat API listening on port ${env.PORT}`);
});

async function shutdown(signal: string) {
  console.info(`${signal} received; shutting down`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
