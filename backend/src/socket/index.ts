import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { prisma } from "../config/db.js";
import { env, parseCorsOrigins } from "../config/env.js";
import { extractBearerToken } from "../middleware/auth.js";
import { SlidingWindowLimiter } from "../middleware/rateLimit.js";
import { isBlockedBetween } from "../modules/blocks/blocks.routes.js";
import { verifyAccessToken, type AccessTokenPayload } from "../utils/jwt.js";

const conversationIdSchema = z.object({
  conversationId: z.string().min(1),
});

const sendMessageSchema = z.object({
  conversationId: z.string().min(1),
  content: z.string().trim().min(1).max(4000),
});

export interface SocketData {
  user: AccessTokenPayload;
}

export interface SocketOptions {
  corsOrigin?: string;
  maxMessagesPerWindow?: number;
  messageWindowMs?: number;
}

type AckFn = (response: Record<string, unknown>) => void;

function isTokenExpired(user: AccessTokenPayload): boolean {
  return typeof user.exp === "number" && Date.now() >= user.exp * 1000;
}

function readHandshakeToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.length > 0) {
    return authToken;
  }
  return extractBearerToken(socket.handshake.headers.authorization);
}

export function createSocketServer(httpServer: HttpServer, options: SocketOptions = {}) {
  const allowedOrigins = options.corsOrigin ? parseCorsOrigins(options.corsOrigin) : env.corsOrigins;
  const maxMessages = options.maxMessagesPerWindow ?? 20;
  const messageWindowMs = options.messageWindowMs ?? 10_000;

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    },
  });

  const onlineSockets = new Map<string, Set<string>>();

  function getOnlineUserIds(): string[] {
    return Array.from(onlineSockets.keys());
  }

  io.use((socket, next) => {
    const token = readHandshakeToken(socket);
    if (!token) {
      next(new Error("Unauthorized: missing token"));
      return;
    }

    try {
      const user = verifyAccessToken(token);
      (socket.data as SocketData).user = user;
      next();
    } catch {
      next(new Error("Unauthorized: invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const { user } = socket.data as SocketData;
    const messageLimiter = new SlidingWindowLimiter(maxMessages, messageWindowMs);
    const typingLimiter = new SlidingWindowLimiter(10, 5_000);
    void socket.join(`user:${user.sub}`);

    const userSockets = onlineSockets.get(user.sub) ?? new Set<string>();
    const wasOffline = userSockets.size === 0;
    userSockets.add(socket.id);
    onlineSockets.set(user.sub, userSockets);
    if (wasOffline) {
      io.emit("presence:update", { userId: user.sub, online: true });
    }

    socket.on("presence:list", (ack?: AckFn) => {
      ack?.({ ok: true, userIds: getOnlineUserIds() });
    });

    socket.on("disconnect", () => {
      const current = onlineSockets.get(user.sub);
      if (!current) return;
      current.delete(socket.id);
      if (current.size === 0) {
        onlineSockets.delete(user.sub);
        io.emit("presence:update", { userId: user.sub, online: false });
      }
    });

    socket.on("conversation:join", async (payload: unknown, ack?: AckFn) => {
      if (isTokenExpired(user)) {
        ack?.({ ok: false, error: "Unauthorized: token expired" });
        socket.disconnect(true);
        return;
      }

      const parsed = conversationIdSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: "Invalid conversationId" });
        return;
      }

      try {
        const membership = await prisma.conversationMember.findUnique({
          where: {
            conversationId_userId: {
              conversationId: parsed.data.conversationId,
              userId: user.sub,
            },
          },
          select: { id: true },
        });

        if (!membership) {
          ack?.({ ok: false, error: "Forbidden" });
          return;
        }

        await socket.join(`conversation:${parsed.data.conversationId}`);
        ack?.({ ok: true });
      } catch (err) {
        console.error("conversation:join error:", err);
        ack?.({ ok: false, error: "Internal Server Error" });
      }
    });

    socket.on("conversation:leave", (payload: unknown, ack?: AckFn) => {
      const parsed = conversationIdSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: "Invalid conversationId" });
        return;
      }
      void socket.leave(`conversation:${parsed.data.conversationId}`);
      ack?.({ ok: true });
    });

    socket.on("message:send", async (payload: unknown, ack?: AckFn) => {
      if (isTokenExpired(user)) {
        ack?.({ ok: false, error: "Unauthorized: token expired" });
        socket.disconnect(true);
        return;
      }

      if (!messageLimiter.allow()) {
        ack?.({ ok: false, error: "Too many messages sent. Please slow down." });
        return;
      }

      const parsed = sendMessageSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: "Invalid message payload" });
        return;
      }

      try {
        const conversation = await prisma.conversation.findUnique({
          where: { id: parsed.data.conversationId },
          select: {
            id: true,
            isGroup: true,
            members: { select: { userId: true } },
          },
        });

        if (!conversation || !conversation.members.some((m) => m.userId === user.sub)) {
          ack?.({ ok: false, error: "Forbidden" });
          return;
        }

        if (!conversation.isGroup) {
          const otherMember = conversation.members.find((m) => m.userId !== user.sub);
          if (otherMember && (await isBlockedBetween(user.sub, otherMember.userId))) {
            ack?.({ ok: false, error: "Cannot send message to a blocked user" });
            return;
          }
        }

        const [message] = await prisma.$transaction([
          prisma.message.create({
            data: {
              conversationId: parsed.data.conversationId,
              senderId: user.sub,
              content: parsed.data.content,
            },
            select: {
              id: true,
              conversationId: true,
              senderId: true,
              content: true,
              createdAt: true,
            },
          }),
          prisma.conversation.update({
            where: { id: parsed.data.conversationId },
            data: { updatedAt: new Date() },
            select: { id: true },
          }),
        ]);

        io.to(`conversation:${parsed.data.conversationId}`).emit("message:new", message);
        ack?.({ ok: true, message });
      } catch (err) {
        console.error("message:send error:", err);
        ack?.({ ok: false, error: "Internal Server Error" });
      }
    });

    socket.on("typing:start", (payload: unknown) => {
      if (!typingLimiter.allow()) return;
      const parsed = conversationIdSchema.safeParse(payload);
      if (!parsed.success) return;
      socket.to(`conversation:${parsed.data.conversationId}`).emit("typing:start", {
        conversationId: parsed.data.conversationId,
        userId: user.sub,
      });
    });

    socket.on("typing:stop", (payload: unknown) => {
      if (!typingLimiter.allow()) return;
      const parsed = conversationIdSchema.safeParse(payload);
      if (!parsed.success) return;
      socket.to(`conversation:${parsed.data.conversationId}`).emit("typing:stop", {
        conversationId: parsed.data.conversationId,
        userId: user.sub,
      });
    });
  });

  return io;
}
