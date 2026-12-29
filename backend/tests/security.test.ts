import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { io as createClient } from "socket.io-client";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createRateLimiter, SlidingWindowLimiter } from "../src/middleware/rateLimit.js";
import { createSocketServer } from "../src/socket/index.js";
import { parseCookies } from "../src/utils/cookies.js";
import { signAccessToken } from "../src/utils/jwt.js";

describe("security hardening", () => {
  it("parses cookie headers safely", () => {
    expect(parseCookies("a=1; securechat_refresh=abc%3D123; empty=")).toEqual({
      a: "1",
      securechat_refresh: "abc=123",
      empty: "",
    });
    expect(parseCookies(undefined)).toEqual({});
  });

  it("enforces SlidingWindowLimiter thresholds", () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    expect(limiter.allow(100)).toBe(true);
    expect(limiter.allow(200)).toBe(true);
    expect(limiter.allow(300)).toBe(false);
    expect(limiter.allow(1101)).toBe(true);
  });

  it("sets Helmet security headers, enforces CORS allowlist, and rejects >100kb bodies", async () => {
    const server = http.createServer(
      createApp({ corsOrigin: "http://allowed.example,http://also-allowed.example" }),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const allowedRes = await fetch(`${baseUrl}/health`, {
        headers: { Origin: "http://allowed.example" },
      });
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(allowedRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(allowedRes.headers.get("x-powered-by")).toBeNull();
      expect(allowedRes.headers.get("access-control-allow-origin")).toBe("http://allowed.example");

      const blockedOriginRes = await fetch(`${baseUrl}/health`, {
        headers: { Origin: "http://evil.example" },
      });
      expect(blockedOriginRes.headers.get("access-control-allow-origin")).toBeNull();

      const oversized = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "x".repeat(120_000) }),
      });
      expect(oversized.status).toBe(413);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("returns 429 when HTTP rate limiter threshold is exceeded", async () => {
    const app = express();
    app.use(createRateLimiter({ windowMs: 60_000, limit: 2, message: "Too many" }));
    app.get("/ping", (_req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      expect((await fetch(`${baseUrl}/ping`)).status).toBe(200);
      expect((await fetch(`${baseUrl}/ping`)).status).toBe(200);
      expect((await fetch(`${baseUrl}/ping`)).status).toBe(429);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("throttles burst message:send events per socket", async () => {
    const server = http.createServer(createApp());
    const io = createSocketServer(server, { maxMessagesPerWindow: 2, messageWindowMs: 10_000 });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const token = signAccessToken({
      sub: "user_1",
      email: "alice@example.com",
      username: "alice",
      role: "USER",
    });

    try {
      const thirdAck = await new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
        const client = createClient(`http://127.0.0.1:${port}`, {
          reconnection: false,
          auth: { token },
        });
        client.on("connect", () => {
          // Use invalid payloads so DB is not queried while still hitting the limiter
          client.emit("message:send", {}, () => {});
          client.emit("message:send", {}, () => {});
          client.emit("message:send", {}, (ack: { ok: boolean; error?: string }) => {
            client.close();
            resolve(ack);
          });
        });
        client.on("connect_error", (err) => {
          client.close();
          reject(err);
        });
      });

      expect(thirdAck.ok).toBe(false);
      expect(thirdAck.error).toContain("Too many messages");
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
});
