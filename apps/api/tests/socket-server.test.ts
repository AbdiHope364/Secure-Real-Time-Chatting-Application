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
  const session = {
    sessionId: "session-id",
    userId: "user-id",
    username: "alice",
    expiresAt: new Date(Date.now() + 60_000),
  };
  const authService = {
    validateSession: vi.fn(async (token: string) => token === "valid-token" ? session : null),
    validateSessionById: vi.fn(async () => session),
    onSessionRevoked: vi.fn((listener: typeof revokeSession) => {
      revokeSession = listener;
      return () => { revokeSession = undefined; };
    }),
  };
  const conversations = {
    getActivePeerIds: vi.fn(async () => []),
    getActiveMemberIds: vi.fn(async () => []),
    getConversationForJoin: vi.fn(async () => { throw new ConversationNotFoundError(); }),
  };
  const db = {
    privacySetting: { findUnique: vi.fn(async () => null) },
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

  function connect(cookie?: string) {
    return createSocketClient(url, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: {
        Origin: env.APP_ORIGIN,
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
});
