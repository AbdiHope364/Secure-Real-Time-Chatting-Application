import http from "node:http";
import type { AddressInfo } from "node:net";
import { io as createClient, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/config/db.js";
import { createSocketServer } from "../src/socket/index.js";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function waitForConnect(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", (err) => reject(err));
  });
}

describe.skipIf(!hasDatabase)("DB-backed integration suite", () => {
  let server: http.Server;
  let io: ReturnType<typeof createSocketServer>;
  let baseUrl: string;

  const stamp = Date.now();
  const aliceCreds = {
    email: `it_alice_${stamp}@example.com`,
    username: `it_alice_${stamp}`,
    displayName: "IT Alice",
    password: "StrongPassword123!",
  };
  const bobCreds = {
    email: `it_bob_${stamp}@example.com`,
    username: `it_bob_${stamp}`,
    displayName: "IT Bob",
    password: "StrongPassword123!",
  };
  const modCreds = {
    email: `it_mod_${stamp}@example.com`,
    username: `it_mod_${stamp}`,
    displayName: "IT Mod",
    password: "StrongPassword123!",
  };
  const carolCreds = {
    email: `it_carol_${stamp}@example.com`,
    username: `it_carol_${stamp}`,
    displayName: "IT Carol",
    password: "StrongPassword123!",
  };

  let aliceId = "";
  let bobId = "";
  let modId = "";
  let carolId = "";

  let aliceToken = "";
  let aliceRefresh = "";
  let bobToken = "";
  let modToken = "";
  let carolToken = "";
  let directConvId = "";
  let messageId = "";
  let reportId = "";

  const createdUserIds: string[] = [];

  async function api(
    method: string,
    path: string,
    options: { body?: unknown; token?: string; cookie?: string } = {},
  ) {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.token) headers["Authorization"] = `Bearer ${options.token}`;
    if (options.cookie) headers["Cookie"] = options.cookie;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    return { status: res.status, data, headers: res.headers };
  }

  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    io = createSocketServer(server);
    app.locals.io = io;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.report.deleteMany({
        where: {
          OR: [
            { reporterId: { in: createdUserIds } },
            { reportedUserId: { in: createdUserIds } },
          ],
        },
      });
      await prisma.conversation.deleteMany({
        where: { members: { some: { userId: { in: createdUserIds } } } },
      });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("registers users, rejects duplicates, sets HttpOnly cookie, and rotates refresh tokens", async () => {
    const rA = await api("POST", "/api/auth/register", { body: aliceCreds });
    expect(rA.status).toBe(201);
    expect(rA.data.user.passwordHash).toBeUndefined();
    expect(rA.headers.get("set-cookie")).toContain("securechat_refresh=");
    expect(rA.headers.get("set-cookie")).toContain("HttpOnly");
    aliceId = rA.data.user.id;
    aliceToken = rA.data.accessToken;
    aliceRefresh = rA.data.refreshToken;
    createdUserIds.push(aliceId);

    const dup = await api("POST", "/api/auth/register", { body: aliceCreds });
    expect(dup.status).toBe(409);

    const rB = await api("POST", "/api/auth/register", { body: bobCreds });
    expect(rB.status).toBe(201);
    bobId = rB.data.user.id;
    bobToken = rB.data.accessToken;
    createdUserIds.push(bobId);

    const rM = await api("POST", "/api/auth/register", { body: modCreds });
    expect(rM.status).toBe(201);
    modId = rM.data.user.id;
    createdUserIds.push(modId);
    await prisma.user.update({ where: { id: modId }, data: { role: "MODERATOR" } });
    const modLogin = await api("POST", "/api/auth/login", {
      body: { email: modCreds.email, password: modCreds.password },
    });
    expect(modLogin.status).toBe(200);
    modToken = modLogin.data.accessToken;

    const rC = await api("POST", "/api/auth/register", { body: carolCreds });
    expect(rC.status).toBe(201);
    carolId = rC.data.user.id;
    carolToken = rC.data.accessToken;
    createdUserIds.push(carolId);

    // Wrong password returns 401
    const badLogin = await api("POST", "/api/auth/login", {
      body: { email: aliceCreds.email, password: "WrongPassword!" },
    });
    expect(badLogin.status).toBe(401);

    // Cookie-based refresh rotates token and invalidates old token
    const refreshed = await api("POST", "/api/auth/refresh", {
      cookie: `securechat_refresh=${encodeURIComponent(aliceRefresh)}`,
      body: {},
    });
    expect(refreshed.status).toBe(200);
    const oldRefreshReuse = await api("POST", "/api/auth/refresh", {
      body: { refreshToken: aliceRefresh },
    });
    expect(oldRefreshReuse.status).toBe(401);
    aliceToken = refreshed.data.accessToken;
    aliceRefresh = refreshed.data.refreshToken;
  }, 20_000);

  it("supports public user search, profile update, direct reuse, and group creation", async () => {
    const search = await api("GET", `/api/users?q=it_bob_${stamp}`, { token: aliceToken });
    expect(search.status).toBe(200);
    expect(search.data.users).toHaveLength(1);
    expect(search.data.users[0].email).toBeUndefined();

    const updated = await api("PATCH", "/api/users/me", {
      token: aliceToken,
      body: { displayName: "IT Alice Updated" },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.user.displayName).toBe("IT Alice Updated");

    const conv1 = await api("POST", "/api/conversations", {
      token: aliceToken,
      body: { isGroup: false, memberIds: [bobId] },
    });
    expect(conv1.status).toBe(201);
    directConvId = conv1.data.conversation.id;

    // Reusing existing direct conversation returns 200 with same id
    const conv2 = await api("POST", "/api/conversations", {
      token: aliceToken,
      body: { isGroup: false, memberIds: [bobId] },
    });
    expect(conv2.status).toBe(200);
    expect(conv2.data.conversation.id).toBe(directConvId);

    const group = await api("POST", "/api/conversations", {
      token: aliceToken,
      body: { isGroup: true, title: "Integration Group", memberIds: [bobId, carolId] },
    });
    expect(group.status).toBe(201);
    expect(group.data.conversation.members).toHaveLength(3);
  });

  it("delivers real-time messages, tracks presence/unread, and supports pagination/edit/delete", async () => {
    const aliceSock = createClient(baseUrl, { auth: { token: aliceToken }, reconnection: false });
    const bobSock = createClient(baseUrl, { auth: { token: bobToken }, reconnection: false });
    const carolSock = createClient(baseUrl, { auth: { token: carolToken }, reconnection: false });

    await Promise.all([waitForConnect(aliceSock), waitForConnect(bobSock), waitForConnect(carolSock)]);

    try {
      const presence = await new Promise<{ ok: boolean; userIds: string[] }>((resolve) =>
        aliceSock.emit("presence:list", resolve),
      );
      expect(presence.userIds).toEqual(expect.arrayContaining([aliceId, bobId, carolId]));

      // Non-member cannot join direct conversation
      const carolJoin = await new Promise<{ ok: boolean; error?: string }>((resolve) =>
        carolSock.emit("conversation:join", { conversationId: directConvId }, resolve),
      );
      expect(carolJoin.ok).toBe(false);

      await new Promise<void>((resolve) =>
        aliceSock.emit("conversation:join", { conversationId: directConvId }, () => resolve()),
      );
      await new Promise<void>((resolve) =>
        bobSock.emit("conversation:join", { conversationId: directConvId }, () => resolve()),
      );

      const received = new Promise<{ id: string; content: string }>((resolve) =>
        bobSock.once("message:new", resolve),
      );
      const sendAck = await new Promise<{ ok: boolean; message?: { id: string } }>((resolve) =>
        aliceSock.emit("message:send", { conversationId: directConvId, content: "Msg 1" }, resolve),
      );
      expect(sendAck.ok).toBe(true);
      const msg1 = await received;
      expect(msg1.content).toBe("Msg 1");
      messageId = msg1.id;

      // Send two more messages to test cursor pagination and unread count
      await api("POST", `/api/conversations/${directConvId}/messages`, {
        token: aliceToken,
        body: { content: "Msg 2" },
      });
      await api("POST", `/api/conversations/${directConvId}/messages`, {
        token: aliceToken,
        body: { content: "Msg 3" },
      });

      const bobConvs = await api("GET", "/api/conversations", { token: bobToken });
      const bobDirect = bobConvs.data.conversations.find(
        (c: { id: string }) => c.id === directConvId,
      );
      expect(bobDirect.unreadCount).toBe(3);

      const readRes = await api("POST", `/api/conversations/${directConvId}/read`, {
        token: bobToken,
      });
      expect(readRes.status).toBe(200);
      const bobConvsAfter = await api("GET", "/api/conversations", { token: bobToken });
      const bobDirectAfter = bobConvsAfter.data.conversations.find(
        (c: { id: string }) => c.id === directConvId,
      );
      expect(bobDirectAfter.unreadCount).toBe(0);

      // Cursor pagination
      const page1 = await api("GET", `/api/conversations/${directConvId}/messages?limit=2`, {
        token: aliceToken,
      });
      expect(page1.status).toBe(200);
      expect(page1.data.messages).toHaveLength(2);
      expect(page1.data.nextCursor).toBeTruthy();

      const page2 = await api(
        "GET",
        `/api/conversations/${directConvId}/messages?limit=2&cursor=${page1.data.nextCursor}`,
        { token: aliceToken },
      );
      expect(page2.status).toBe(200);
      expect(page2.data.messages).toHaveLength(1);
      expect(page2.data.nextCursor).toBeNull();

      // Non-sender cannot edit
      const badEdit = await api("PATCH", `/api/messages/${messageId}`, {
        token: bobToken,
        body: { content: "Hijack" },
      });
      expect(badEdit.status).toBe(403);

      // Sender edit works
      const edit = await api("PATCH", `/api/messages/${messageId}`, {
        token: aliceToken,
        body: { content: "Msg 1 edited" },
      });
      expect(edit.status).toBe(200);
      expect(edit.data.message.editedAt).toBeTruthy();

      // Report before deleting
      const rep = await api("POST", "/api/reports", {
        token: bobToken,
        body: { messageId, reason: "Integration test report", details: "Automated QA check" },
      });
      expect(rep.status).toBe(201);
      reportId = rep.data.report.id;

      // Sender soft-deletes message
      const del = await api("DELETE", `/api/messages/${messageId}`, { token: aliceToken });
      expect(del.status).toBe(204);
    } finally {
      aliceSock.close();
      bobSock.close();
      carolSock.close();
    }
  });

  it("enforces blocking, moderation reports, audit logs, privacy controls, password change, and account deletion", async () => {
    // Block prevents REST & new direct conversation
    expect((await api("POST", `/api/blocks/${bobId}`, { token: aliceToken })).status).toBe(201);
    const blockedSend = await api("POST", `/api/conversations/${directConvId}/messages`, {
      token: aliceToken,
      body: { content: "Blocked" },
    });
    expect(blockedSend.status).toBe(403);
    expect((await api("DELETE", `/api/blocks/${bobId}`, { token: aliceToken })).status).toBe(204);

    // Bob sees own report, gets 403 on mod queue
    const myReports = await api("GET", "/api/reports/mine", { token: bobToken });
    expect(myReports.status).toBe(200);
    expect(myReports.data.reports.some((r: { id: string }) => r.id === reportId)).toBe(true);
    expect((await api("GET", "/api/reports", { token: bobToken })).status).toBe(403);

    // Moderator resolves report and reads audit logs
    const resolved = await api("PATCH", `/api/reports/${reportId}`, {
      token: modToken,
      body: { status: "RESOLVED" },
    });
    expect(resolved.status).toBe(200);
    expect(resolved.data.report.resolvedAt).toBeTruthy();

    const audit = await api("GET", "/api/audit?limit=100", { token: modToken });
    expect(audit.status).toBe(200);
    expect(audit.data.logs.some((l: { action: string }) => l.action === "report.status_updated")).toBe(
      true,
    );

    // Privacy consent accept/revoke & data export
    expect(
      (await api("POST", "/api/privacy/consents", { token: aliceToken, body: { policyVersion: "1.0" } }))
        .status,
    ).toBe(201);
    const exported = await api("GET", "/api/privacy/export", { token: aliceToken });
    expect(exported.status).toBe(200);
    expect(exported.data.profile.passwordHash).toBeUndefined();
    expect(
      exported.data.sentMessages.find((m: { id: string }) => m.id === messageId).content,
    ).toBe("");
    expect(
      (await api("DELETE", "/api/privacy/consents/1.0", { token: aliceToken })).status,
    ).toBe(204);

    // Password change revokes sessions and updates credentials
    const pwChange = await api("POST", "/api/auth/change-password", {
      token: aliceToken,
      body: { currentPassword: aliceCreds.password, newPassword: "NewStrongPassword456!" },
    });
    expect(pwChange.status).toBe(200);
    expect(
      (
        await api("POST", "/api/auth/login", {
          body: { email: aliceCreds.email, password: aliceCreds.password },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await api("POST", "/api/auth/login", {
          body: { email: aliceCreds.email, password: "NewStrongPassword456!" },
        })
      ).status,
    ).toBe(200);

    // Account deletion anonymizes and prevents login
    expect((await api("DELETE", "/api/privacy/account", { token: carolToken })).status).toBe(204);
    expect(
      (
        await api("POST", "/api/auth/login", {
          body: { email: carolCreds.email, password: carolCreds.password },
        })
      ).status,
    ).toBe(401);
  }, 20_000);
});
