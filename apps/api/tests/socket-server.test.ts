import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { once } from "node:events";
import { io as createSocketClient, type Socket as ClientSocket } from "socket.io-client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { env } from "../src/config/env";
import type { AuthService } from "../src/modules/auth/auth.service";
import { ConversationNotFoundError } from "../src/modules/conversations/conversations.service";
import { SOCKET_EVENTS } from "@securechat/shared";
import { attachSocketServer } from "../src/socket/socket-server";

const testConversationId = "c1234567890123456789012345";

async function createRealtimeFixture() {
  let revokeSession: ((event: { kind: "session"; sessionId: string } | { kind: "user"; userId: string }) => void) | undefined;
  const sessions = {
    "valid-token": {
      sessionId: "session-id",
      userId: "user-id",
      username: "alice",
      expiresAt: new Date(Date.now() + 60_000),
    },
    "peer-token": {
      sessionId: "peer-session-id",
      userId: "peer-id",
      username: "bob",
      expiresAt: new Date(Date.now() + 60_000),
    },
  };
  const authService = {
    validateSession: vi.fn(async (token: keyof typeof sessions) => sessions[token] ?? null),
    validateSessionById: vi.fn(async (sessionId: string) =>
      Object.values(sessions).find((session) => session.sessionId === sessionId) ?? null,
    ),
    onSessionRevoked: vi.fn((listener: typeof revokeSession) => {
      revokeSession = listener;
      return () => { revokeSession = undefined; };
    }),
  };
  const conversations = {
    getActivePeerIds: vi.fn(async (userId: string) => {
      if (userId === "user-id") return ["peer-id"];
      if (userId === "peer-id") return ["user-id"];
      return [];
    }),
    getActiveMemberIds: vi.fn(async () => ["user-id", "peer-id"]),
    getConversationForJoin: vi.fn(async () => { throw new ConversationNotFoundError(); }),
  };
  const db = {
    privacySetting: {
      findUnique: vi.fn(async () => ({ onlineVisibility: "EVERYONE", lastSeen: "EVERYONE" })),
    },
  };
  const server = createServer();
  const realtime = attachSocketServer(
    server,
    authService as unknown as AuthService,
    conversations as never,
    db as never,
  );
  server.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;

  function connect(cookie?: string, reconnection = false, origin: string | undefined = env.APP_ORIGIN) {
    return createSocketClient(url, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection,
      extraHeaders: {
        ...(origin ? { Origin: origin } : {}),
        ...(cookie ? { Cookie: `${env.SESSION_COOKIE_NAME}=${cookie}` } : {}),
      },
    });
  }

  return { authService, conversations, connect, realtime, revoke: (event: Parameters<NonNullable<typeof revokeSession>>[0]) => revokeSession?.(event) };
}

async function closeSocket(socket: ClientSocket | undefined) {
  if (!socket) return;
  if (!socket.connected) {
    socket.close();
    return;
  }
  await new Promise<void>((resolve) => {
    socket.once("disconnect", () => resolve());
    socket.disconnect();
  });
}

describe("authenticated Socket.IO", () => {
  let closeRealtime: (() => Promise<void>) | undefined;
  let sockets: ClientSocket[] = [];

  afterEach(async () => {
    await Promise.all(sockets.map((socket) => closeSocket(socket)));
    sockets = [];
    await closeRealtime?.();
    closeRealtime = undefined;
  });

  function waitForConnect(socket: ClientSocket) {
    return new Promise<void>((resolve, reject) => {
      socket.once("connect", () => resolve());
      socket.once("connect_error", reject);
    });
  }

  test("requires a valid session cookie and rejects joining conversations without membership", async () => {
    const fixture = await createRealtimeFixture();
    closeRealtime = fixture.realtime.close;
    const address = fixture.connect();
    sockets.push(address);
    const unauthorizedConnection = new Promise<Error>((resolve) => {
      address.once("connect_error", resolve);
    });
    expect(await unauthorizedConnection).toBeInstanceOf(Error);

    const socket = fixture.connect("valid-token");
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const response = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
      socket.emit(SOCKET_EVENTS.CONVERSATION_JOIN, { conversationId: testConversationId }, resolve);
    });

    expect(fixture.authService.validateSession).toHaveBeenCalledWith("valid-token");
    expect(fixture.conversations.getConversationForJoin).toHaveBeenCalledWith("user-id", testConversationId);
    expect(response).toMatchObject({ ok: false, code: "not_found" });

    const disconnected = new Promise<void>((resolve) => socket.once("disconnect", () => resolve()));
    fixture.revoke({ kind: "session", sessionId: "session-id" });
    await disconnected;
  });

  test("accepts a missing Origin but rejects a foreign Origin", async () => {
    const fixture = await createRealtimeFixture();
    closeRealtime = fixture.realtime.close;

    const sameOriginSocket = fixture.connect("valid-token", false, undefined);
    sockets.push(sameOriginSocket);
    await waitForConnect(sameOriginSocket);

    expect(fixture.authService.validateSession).toHaveBeenCalledWith("valid-token");

    const foreignOriginSocket = fixture.connect(
      "valid-token",
      false,
      "https://attacker.example",
    );
    sockets.push(foreignOriginSocket);

    await expect(new Promise<void>((resolve, reject) => {
      foreignOriginSocket.once("connect", resolve);
      foreignOriginSocket.once("connect_error", reject);
    })).rejects.toBeInstanceOf(Error);
  });

  test("keeps presence online until the user's last socket disconnects", async () => {
    const fixture = await createRealtimeFixture();
    closeRealtime = fixture.realtime.close;

    const peer = fixture.connect("peer-token");
    const firstUserSocket = fixture.connect("valid-token");
    const secondUserSocket = fixture.connect("valid-token");
    sockets.push(peer, firstUserSocket, secondUserSocket);

    const presenceEvents: Array<{ userId: string; online?: boolean }> = [];
    peer.on(SOCKET_EVENTS.PRESENCE_UPDATE, (event) => presenceEvents.push(event));
    await waitForConnect(peer);
    const firstOnline = new Promise<{ userId: string; online?: boolean }>((resolve) => {
      peer.once(SOCKET_EVENTS.PRESENCE_UPDATE, resolve);
    });
    await waitForConnect(firstUserSocket);
    await expect(firstOnline).resolves.toMatchObject({ userId: "user-id", online: true });
    await waitForConnect(secondUserSocket);

    await new Promise((resolve) => setTimeout(resolve, 30));
    const disconnectFirst = new Promise<void>((resolve) => firstUserSocket.once("disconnect", () => resolve()));
    firstUserSocket.disconnect();
    await disconnectFirst;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(presenceEvents.filter((event) => event.userId === "user-id" && event.online === false)).toHaveLength(0);

    const lastOffline = new Promise<{ userId: string; online?: boolean }>((resolve) => {
      peer.once(SOCKET_EVENTS.PRESENCE_UPDATE, resolve);
    });
    const disconnectSecond = new Promise<void>((resolve) => secondUserSocket.once("disconnect", () => resolve()));
    secondUserSocket.disconnect();
    await disconnectSecond;
    await expect(lastOffline).resolves.toMatchObject({ userId: "user-id", online: false });
  });

  test("reauthenticates and reconnects after a transport interruption", async () => {
    const fixture = await createRealtimeFixture();
    closeRealtime = fixture.realtime.close;
    const socket = fixture.connect("valid-token", true);
    sockets.push(socket);
    let connectionCount = 0;
    const reconnected = new Promise<void>((resolve) => {
      socket.on("connect", () => {
        connectionCount += 1;
        if (connectionCount === 2) resolve();
      });
    });

    await waitForConnect(socket);
    socket.io.engine.close();
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Socket did not reconnect")), 5_000);
      reconnected.then(() => {
        clearTimeout(timeout);
        resolve();
      }, reject);
    });

    expect(fixture.authService.validateSession).toHaveBeenCalledTimes(2);
  });
});
