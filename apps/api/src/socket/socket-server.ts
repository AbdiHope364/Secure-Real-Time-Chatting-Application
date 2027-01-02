import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import {
  conversationRoomSchema,
  messageReceiptSchema,
  sendMessageSchema,
  SOCKET_EVENTS,
} from "@securechat/shared";
import { env } from "../config/env";
import type { AuthService } from "../modules/auth/auth.service";
import {
  ConversationConflictError,
  ConversationForbiddenError,
  ConversationNotFoundError,
  ConversationsService,
  GroupMemberLimitError,
  InvalidConversationError,
  LastGroupAdminError,
} from "../modules/conversations/conversations.service";
import { onConversationChange } from "../modules/conversations/conversation-events";
import { canView } from "../modules/privacy/privacy.service";
import { readSessionToken } from "../middleware/authenticate";
import { prisma, type PrismaClient } from "@securechat/database";

type SocketAckResponse =
  | { ok: true; data?: unknown }
  | { ok: false; code: string; error: string };
type SocketAck = (response: SocketAckResponse) => void;
type SocketPayloadHandler = (payload: unknown, ack?: SocketAck) => void;

type ClientToServerEvents = {
  "conversation:join": SocketPayloadHandler;
  "conversation:leave": SocketPayloadHandler;
  "message:send": SocketPayloadHandler;
  "message:delivered": SocketPayloadHandler;
  "message:read": SocketPayloadHandler;
  "typing:start": SocketPayloadHandler;
  "typing:stop": SocketPayloadHandler;
};

type ServerMessage = {
  id: string;
  conversationId: string;
  senderId: string | null;
  sender: string;
  content: string;
  sentAt: string;
  own: boolean;
  status?: "sent";
};

type ServerToClientEvents = {
  "message:new": (message: ServerMessage) => void;
  "message:delivered": (receipt: { messageId: string; conversationId: string; deliveredAt: string }) => void;
  "message:read": (receipt: { messageId: string; conversationId: string; readAt: string }) => void;
  "typing:start": (input: { conversationId: string; userId: string }) => void;
  "typing:stop": (input: { conversationId: string; userId: string }) => void;
  "presence:update": (input: { userId: string; online?: boolean; lastSeenAt?: string }) => void;
  "conversation:updated": (input: { conversationId: string; removed: boolean }) => void;
  "socket:error": (input: { event: string; code: string; error: string }) => void;
};

type SocketData = {
  userId: string;
  sessionId: string;
  expiresAt: number;
};

type ChatSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type RealtimeIO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const userRoom = (userId: string) => `user:${userId}`;
const sessionRoom = (sessionId: string) => `session:${sessionId}`;
const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

function socketError(error: unknown): { code: string; message: string; internal: boolean } {
  if (error instanceof ConversationNotFoundError) {
    return { code: "not_found", message: "Conversation not found", internal: false };
  }
  if (error instanceof ConversationForbiddenError) {
    return { code: "forbidden", message: "Group administrator access required", internal: false };
  }
  if (error instanceof ConversationConflictError) {
    return { code: "conflict", message: "The group changed while processing this request", internal: false };
  }
  if (error instanceof GroupMemberLimitError) {
    return { code: "group_full", message: "Group member limit reached", internal: false };
  }
  if (error instanceof InvalidConversationError) {
    return { code: "invalid_request", message: "Invalid conversation request", internal: false };
  }
  if (error instanceof LastGroupAdminError) {
    return { code: "last_admin", message: "A group must have at least one active administrator", internal: false };
  }
  return { code: "internal_error", message: "The request could not be completed", internal: true };
}

function allowEvent(socket: ChatSocket, name: string, limit: number, windowMs: number) {
  const now = Date.now();
  const state = rateLimits.get(socket) ?? new Map<string, { startedAt: number; count: number }>();
  const current = state.get(name);
  if (!current || now - current.startedAt >= windowMs) {
    state.set(name, { startedAt: now, count: 1 });
    rateLimits.set(socket, state);
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

const rateLimits = new WeakMap<ChatSocket, Map<string, { startedAt: number; count: number }>>();

export function attachSocketServer(
  httpServer: HttpServer,
  authService: AuthService,
  conversations: ConversationsService,
  db: PrismaClient = prisma,
) {
  const io: RealtimeIO = new Server(httpServer, {
    path: "/socket.io",
    addTrailingSlash: false,
    cors: { origin: env.APP_ORIGIN, credentials: true },
    allowRequest: (request, callback) => {
      callback(null, !request.headers.origin || request.headers.origin === env.APP_ORIGIN);
    },
  });

  io.use((socket, next) => {
    const token = readSessionToken(socket.handshake.headers.cookie);
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }

    void authService.validateSession(token).then((session) => {
      if (!session || session.role === "ADMIN") {
        next(new Error("Authentication required"));
        return;
      }
      socket.data.userId = session.userId;
      socket.data.sessionId = session.sessionId;
      socket.data.expiresAt = session.expiresAt.getTime();
      next();
    }).catch(() => {
      console.error("SECURITY: Socket.IO handshake session validation failed");
      next(new Error("Authentication unavailable"));
    });
  });

  const unsubscribeRevocations = authService.onSessionRevoked((event) => {
    if (event.kind === "session") {
      io.in(sessionRoom(event.sessionId)).disconnectSockets(true);
    } else {
      io.in(userRoom(event.userId)).disconnectSockets(true);
    }
  });

  const unsubscribeConversationChanges = onConversationChange((change) => {
    void conversations.getActiveMemberIds(change.conversationId).then((memberIds) => {
      for (const memberId of memberIds) {
        io.to(userRoom(memberId)).emit(SOCKET_EVENTS.CONVERSATION_UPDATED, {
          conversationId: change.conversationId,
          removed: false,
        });
      }
      if (change.removedUserId) {
        io.in(userRoom(change.removedUserId)).socketsLeave(conversationRoom(change.conversationId));
        io.to(userRoom(change.removedUserId)).emit(SOCKET_EVENTS.CONVERSATION_UPDATED, {
          conversationId: change.conversationId,
          removed: true,
        });
      }
    }).catch(() => {
      console.error("Realtime conversation membership notification failed");
    });
  });

  io.on("connection", (socket) => {
    const typedSocket = socket as ChatSocket;
    const { userId, sessionId, expiresAt } = typedSocket.data;
    const expirationTimer = setTimeout(() => typedSocket.disconnect(true), Math.max(0, expiresAt - Date.now()));
    expirationTimer.unref();
    void typedSocket.join(userRoom(userId));
    void typedSocket.join(sessionRoom(sessionId));

    typedSocket.use((_packet, next) => {
      void authService.validateSessionById(sessionId).then((session) => {
        if (!session || session.userId !== userId) {
          typedSocket.disconnect(true);
          next(new Error("Authentication required"));
          return;
        }
        next();
      }).catch(() => {
        console.error("SECURITY: Socket.IO event session validation failed");
        next(new Error("Authentication unavailable"));
      });
    });

    const typingTimers = new Map<string, NodeJS.Timeout>();
    let userSocketCount = connectedSocketCounts.get(userId) ?? 0;
    connectedSocketCounts.set(userId, userSocketCount + 1);
    if (userSocketCount === 0) {
      void publishPresence(userId, true).catch(() => {
        console.error("Realtime presence update failed");
      });
      void sendInitialPresence(userId).catch(() => {
        console.error("Realtime initial presence delivery failed");
      });
    }

    typedSocket.on(SOCKET_EVENTS.CONVERSATION_JOIN, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.CONVERSATION_JOIN, ack, async () => {
        const input = conversationRoomSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        await conversations.getConversationForJoin(userId, input.data.conversationId);
        await typedSocket.join(conversationRoom(input.data.conversationId));
        return { conversationId: input.data.conversationId };
      });
    });

    typedSocket.on(SOCKET_EVENTS.CONVERSATION_LEAVE, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.CONVERSATION_LEAVE, ack, async () => {
        const input = conversationRoomSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        await conversations.getConversationForJoin(userId, input.data.conversationId);
        await typedSocket.leave(conversationRoom(input.data.conversationId));
        return { conversationId: input.data.conversationId };
      });
    });

    typedSocket.on(SOCKET_EVENTS.MESSAGE_SEND, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.MESSAGE_SEND, ack, async () => {
        if (!allowEvent(typedSocket, "message:send", 30, 60_000)) {
          throw new SocketRateLimitError();
        }
        const input = sendMessageSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();

        const result = await conversations.sendMessage(userId, input.data);
        if (result.created) {
          const memberIds = await conversations.getActiveMemberIds(input.data.conversationId);
          for (const memberId of memberIds) {
            io.to(userRoom(memberId)).except(typedSocket.id).emit(SOCKET_EVENTS.MESSAGE_NEW, {
              id: result.message.id,
              conversationId: result.message.conversationId,
              senderId: result.message.senderId,
              sender: result.message.sender?.username ?? "Deleted account",
              content: result.message.content,
              sentAt: result.message.createdAt.toISOString(),
              own: memberId === userId,
              ...(memberId === userId ? { status: "sent" as const } : {}),
            });
          }
        }

        return {
          message: {
            id: result.message.id,
            conversationId: result.message.conversationId,
            senderId: result.message.senderId,
            sender: result.message.sender?.username ?? "Deleted account",
            content: result.message.content,
            sentAt: result.message.createdAt.toISOString(),
            own: true,
            status: "sent",
          },
          duplicate: !result.created,
        };
      });
    });

    typedSocket.on(SOCKET_EVENTS.MESSAGE_DELIVERED, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.MESSAGE_DELIVERED, ack, async () => {
        if (!allowEvent(typedSocket, "message:delivered", 120, 60_000)) {
          throw new SocketRateLimitError();
        }
        const input = messageReceiptSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        const receipt = await conversations.markDelivered(userId, input.data.messageId);
        if (receipt.senderId) {
          io.to(userRoom(receipt.senderId)).emit(SOCKET_EVENTS.MESSAGE_DELIVERED, {
            messageId: receipt.messageId,
            conversationId: receipt.conversationId,
            deliveredAt: receipt.deliveredAt.toISOString(),
          });
        }
        return { messageId: receipt.messageId };
      });
    });

    typedSocket.on(SOCKET_EVENTS.MESSAGE_READ, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.MESSAGE_READ, ack, async () => {
        if (!allowEvent(typedSocket, "message:read", 120, 60_000)) {
          throw new SocketRateLimitError();
        }
        const input = messageReceiptSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        const receipt = await conversations.markRead(userId, input.data.messageId);
        if (receipt.senderId && receipt.readAt) {
          io.to(userRoom(receipt.senderId)).emit(SOCKET_EVENTS.MESSAGE_READ, {
            messageId: receipt.messageId,
            conversationId: receipt.conversationId,
            readAt: receipt.readAt.toISOString(),
          });
        }
        return { messageId: receipt.messageId, read: Boolean(receipt.readAt) };
      });
    });

    const stopTyping = async (conversationId: string) => {
      const timer = typingTimers.get(conversationId);
      if (timer) clearTimeout(timer);
      typingTimers.delete(conversationId);
      const memberIds = await conversations.getActiveMemberIds(conversationId);
      for (const memberId of memberIds) {
        if (memberId !== userId) {
          io.to(userRoom(memberId)).emit(SOCKET_EVENTS.TYPING_STOP, { conversationId, userId });
        }
      }
    };

    typedSocket.on(SOCKET_EVENTS.TYPING_START, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.TYPING_START, ack, async () => {
        if (!allowEvent(typedSocket, "typing", 10, 10_000)) throw new SocketRateLimitError();
        const input = conversationRoomSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        await conversations.getConversationForJoin(userId, input.data.conversationId);
        const memberIds = await conversations.getActiveMemberIds(input.data.conversationId);
        for (const memberId of memberIds) {
          if (memberId !== userId) {
            io.to(userRoom(memberId)).emit(SOCKET_EVENTS.TYPING_START, {
              conversationId: input.data.conversationId,
              userId,
            });
          }
        }
        const previous = typingTimers.get(input.data.conversationId);
        if (previous) clearTimeout(previous);
        typingTimers.set(input.data.conversationId, setTimeout(() => {
          void stopTyping(input.data.conversationId).catch(() => {
            console.error("Realtime typing timeout cleanup failed");
          });
        }, 6_000));
        return { conversationId: input.data.conversationId };
      });
    });

    typedSocket.on(SOCKET_EVENTS.TYPING_STOP, (payload: unknown, ack?: SocketAck) => {
      handleEvent(typedSocket, SOCKET_EVENTS.TYPING_STOP, ack, async () => {
        if (!allowEvent(typedSocket, "typing", 10, 10_000)) throw new SocketRateLimitError();
        const input = conversationRoomSchema.safeParse(payload);
        if (!input.success) throw new InvalidConversationError();
        await conversations.getConversationForJoin(userId, input.data.conversationId);
        await stopTyping(input.data.conversationId);
        return { conversationId: input.data.conversationId };
      });
    });

    typedSocket.on("disconnect", () => {
      clearTimeout(expirationTimer);
      for (const conversationId of typingTimers.keys()) {
        void stopTyping(conversationId).catch(() => {
          console.error("Realtime typing disconnect cleanup failed");
        });
      }
      const remaining = (connectedSocketCounts.get(userId) ?? 1) - 1;
      if (remaining <= 0) {
        connectedSocketCounts.delete(userId);
        void publishPresence(userId, false).catch(() => {
          console.error("Realtime presence update failed");
        });
      } else {
        connectedSocketCounts.set(userId, remaining);
      }
    });
  });

  async function presencePayload(userId: string, viewerId: string, online: boolean) {
    const settings = await db.privacySetting.findUnique({
      where: { userId },
      select: { onlineVisibility: true, lastSeen: true },
    });
    const payload: { userId: string; online?: boolean; lastSeenAt?: string } = { userId };
    if (canView(settings?.onlineVisibility ?? "NOBODY", userId === viewerId, false)) {
      payload.online = online;
    }
    if (!online && canView(settings?.lastSeen ?? "NOBODY", userId === viewerId, false)) {
      payload.lastSeenAt = new Date().toISOString();
    }
    return Object.keys(payload).length > 1 ? payload : null;
  }

  async function publishPresence(userId: string, online: boolean) {
    const peerIds = await conversations.getActivePeerIds(userId);
    for (const peerId of peerIds) {
      const payload = await presencePayload(userId, peerId, online);
      if (payload) io.to(userRoom(peerId)).emit(SOCKET_EVENTS.PRESENCE_UPDATE, payload);
    }
  }

  async function sendInitialPresence(userId: string) {
    const peerIds = await conversations.getActivePeerIds(userId);
    for (const peerId of peerIds) {
      if (!connectedSocketCounts.has(peerId)) continue;
      const payload = await presencePayload(peerId, userId, true);
      if (payload) io.to(userRoom(userId)).emit(SOCKET_EVENTS.PRESENCE_UPDATE, payload);
    }
  }

  return {
    io,
    close: () => new Promise<void>((resolve) => {
      unsubscribeRevocations();
      unsubscribeConversationChanges();
      io.close(() => resolve());
    }),
  };
}

const connectedSocketCounts = new Map<string, number>();

class SocketRateLimitError extends Error {}

function handleEvent(
  socket: ChatSocket,
  event: string,
  ack: SocketAck | undefined,
  operation: () => Promise<unknown>,
) {
  void operation().then((data) => {
    ack?.({ ok: true, data });
  }).catch((error: unknown) => {
    const result = error instanceof SocketRateLimitError
      ? { code: "rate_limited", message: "Too many events. Please slow down.", internal: false }
      : socketError(error);
    if (result.internal) console.error(`Socket.IO event failed: ${event}`);
    const response = { ok: false as const, code: result.code, error: result.message };
    ack?.(response);
    socket.emit(SOCKET_EVENTS.ERROR, { event, code: response.code, error: response.error });
  });
}
