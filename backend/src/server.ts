import http from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { createSocketServer } from "./socket/index.js";

const app = createApp();
const httpServer = http.createServer(app);
const io = createSocketServer(httpServer);
app.locals.io = io;

httpServer.listen(env.port, () => {
  console.log(`SecureChat API + Socket.IO listening on http://localhost:${env.port}`);
});
