import http from "node:http";
import type { AddressInfo } from "node:net";
import { io as createClient } from "socket.io-client";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createSocketServer } from "../src/socket/index.js";
import {
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from "../src/utils/jwt.js";

describe("auth utilities", () => {
  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    expect(hash).not.toBe("correct-horse-battery-staple");
    expect(await verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("signs and verifies access and refresh tokens separately", () => {
    const access = signAccessToken({
      sub: "user_1",
      email: "alice@example.com",
      username: "alice",
      role: "USER",
    });
    const refresh = signRefreshToken({ sub: "user_1", sid: "session_1" });

    expect(verifyAccessToken(access)).toMatchObject({
      sub: "user_1",
      email: "alice@example.com",
      username: "alice",
      role: "USER",
      type: "access",
    });
    expect(verifyRefreshToken(refresh)).toMatchObject({
      sub: "user_1",
      sid: "session_1",
      type: "refresh",
    });

    expect(() => verifyAccessToken(refresh)).toThrow();
    expect(() => verifyRefreshToken(access)).toThrow();
    expect(hashToken(refresh)).not.toBe(refresh);
  });
});

describe("HTTP auth middleware and Socket.IO JWT handshake", () => {
  it("protects /api/auth/me with Bearer JWT and gates Socket.IO connections", async () => {
    const app = createApp();
    const server = http.createServer(app);
    const io = createSocketServer(server);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const health = await fetch(`${baseUrl}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: "ok" });

      const missingHeader = await fetch(`${baseUrl}/api/auth/me`);
      expect(missingHeader.status).toBe(401);

      const badToken = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: "Bearer not-a-valid-token" },
      });
      expect(badToken.status).toBe(401);

      // Socket without token is rejected
      const noTokenError = await new Promise<string>((resolve) => {
        const client = createClient(baseUrl, { reconnection: false });
        client.on("connect_error", (err) => {
          client.close();
          resolve(err.message);
        });
      });
      expect(noTokenError).toContain("Unauthorized");

      // Socket with invalid token is rejected
      const badTokenError = await new Promise<string>((resolve) => {
        const client = createClient(baseUrl, {
          reconnection: false,
          auth: { token: "invalid.jwt.token" },
        });
        client.on("connect_error", (err) => {
          client.close();
          resolve(err.message);
        });
      });
      expect(badTokenError).toContain("Unauthorized");

      // Socket with valid access JWT connects cleanly
      const validAccessToken = signAccessToken({
        sub: "user_1",
        email: "alice@example.com",
        username: "alice",
        role: "USER",
      });

      const connected = await new Promise<boolean>((resolve, reject) => {
        const client = createClient(baseUrl, {
          reconnection: false,
          auth: { token: validAccessToken },
        });
        client.on("connect", () => {
          client.emit("presence:list", (presenceAck: { ok: boolean; userIds: string[] }) => {
            expect(presenceAck.ok).toBe(true);
            expect(presenceAck.userIds).toContain("user_1");
            client.emit("conversation:leave", { conversationId: "conv_1" }, (ack: { ok: boolean }) => {
              client.close();
              resolve(ack.ok);
            });
          });
        });
        client.on("connect_error", (err) => {
          client.close();
          reject(err);
        });
      });
      expect(connected).toBe(true);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});
