import express from "express";
import request from "supertest";
import { expect, test, vi } from "vitest";
import { env } from "../src/config/env";
import type { AuthService } from "../src/modules/auth/auth.service";
import {
  conversationsRouter,
} from "../src/modules/conversations/conversations.routes";
import type { ConversationsService } from "../src/modules/conversations/conversations.service";

const cookie = `${env.SESSION_COOKIE_NAME}=me`;
const conversationId = "clxxxxxxxxxxxxxxxxxxxxxxxx";
const memberId = "clyyyyyyyyyyyyyyyyyyyyyyyy";

function setup() {
  const service = {
    listForUser: vi.fn().mockResolvedValue([
      {
        id: conversationId,
        type: "DIRECT",
        name: "them",
        otherUserId: memberId,
        memberCount: 2,
        role: "MEMBER",
        updatedAt: new Date("2026-12-30T10:00:00Z"),
        lastMessage: {
          id: "clzzzzzzzzzzzzzzzzzzzzzzz",
          content: "Persisted text",
          sentAt: new Date("2026-12-30T09:30:00Z"),
          sender: "them",
        },
      },
    ]),
    createDirect: vi.fn().mockResolvedValue({ id: conversationId }),
    createGroup: vi.fn().mockResolvedValue({ id: conversationId, name: "Test group" }),
    getConversationDetails: vi.fn().mockResolvedValue({
      id: conversationId,
      name: "Test group",
      members: [],
    }),
    getMessages: vi.fn().mockResolvedValue({
      messages: [
        {
          id: "clzzzzzzzzzzzzzzzzzzzzzzz",
          conversationId,
          senderId: memberId,
          sender: "them",
          content: "Persisted text",
          sentAt: new Date("2026-12-30T09:30:00Z"),
          own: false,
        },
      ],
      hasMore: false,
    }),
    addGroupMember: vi.fn().mockResolvedValue(undefined),
    removeGroupMember: vi.fn().mockResolvedValue(undefined),
    setGroupMemberRole: vi.fn().mockResolvedValue(undefined),
    leaveGroup: vi.fn().mockResolvedValue(undefined),
  } as unknown as ConversationsService;

  const authService = {
    validateSession: vi.fn().mockResolvedValue({
      sessionId: "s1",
      userId: "me",
      username: "me",
      expiresAt: new Date(Date.now() + 60_000),
    }),
  } as unknown as AuthService;

  const app = express();
  app.use(express.json());
  app.use("/api/conversations", conversationsRouter(service, authService));

  return { app, service, authService };
}

test("requires authentication to access conversations", async () => {
  const { app, service } = setup();

  const response = await request(app).get("/api/conversations");

  expect(response.status).toBe(401);
  expect(service.listForUser).not.toHaveBeenCalled();
});

test("lists conversations belonging to the authenticated user", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .get("/api/conversations")
    .set("Cookie", cookie);

  expect(response.status).toBe(200);
  expect(response.body.conversations).toHaveLength(1);
  expect(response.body.conversations[0]).toMatchObject({
    id: conversationId,
    name: "them",
    type: "DIRECT",
  });
  expect(service.listForUser).toHaveBeenCalledWith("me");
});

test("rejects invalid direct conversation requests", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .post("/api/conversations/direct")
    .set("Cookie", cookie)
    .set("Origin", env.APP_ORIGIN)
    .send({ userId: "invalid-id" });

  expect(response.status).toBe(400);
  expect(service.createDirect).not.toHaveBeenCalled();
});

test("creates a direct conversation for the authenticated user", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .post("/api/conversations/direct")
    .set("Cookie", cookie)
    .set("Origin", env.APP_ORIGIN)
    .send({ userId: memberId });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    conversation: { id: conversationId },
  });
  expect(service.createDirect).toHaveBeenCalledWith("me", memberId);
});

test("creates a group conversation with validated member IDs", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .post("/api/conversations/groups")
    .set("Cookie", cookie)
    .set("Origin", env.APP_ORIGIN)
    .send({
      name: "  Test group  ",
      memberIds: [memberId],
    });

  expect(response.status).toBe(201);
  expect(response.body.conversation).toMatchObject({
    id: conversationId,
    name: "Test group",
  });
  expect(service.createGroup).toHaveBeenCalledWith(
    "me",
    "Test group",
    [memberId],
  );
});

test("rejects duplicate group member IDs", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .post("/api/conversations/groups")
    .set("Cookie", cookie)
    .set("Origin", env.APP_ORIGIN)
    .send({
      name: "Test group",
      memberIds: [memberId, memberId],
    });

  expect(response.status).toBe(400);
  expect(service.createGroup).not.toHaveBeenCalled();
});

test("returns conversation details for the authenticated member", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .get(`/api/conversations/${conversationId}`)
    .set("Cookie", cookie);

  expect(response.status).toBe(200);
  expect(response.body.conversation).toMatchObject({
    id: conversationId,
    name: "Test group",
  });
  expect(service.getConversationDetails).toHaveBeenCalledWith(
    "me",
    conversationId,
  );
});

test("returns persisted message history for the conversation", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .get(`/api/conversations/${conversationId}/messages`)
    .set("Cookie", cookie);

  expect(response.status).toBe(200);
  expect(response.body.messages).toHaveLength(1);
  expect(response.body.messages[0]).toMatchObject({
    conversationId,
    content: "Persisted text",
    own: false,
  });
  expect(response.body.hasMore).toBe(false);
  expect(service.getMessages).toHaveBeenCalledWith(
    "me",
    conversationId,
    undefined,
    50,
  );
});

test("rejects invalid conversation IDs in message history requests", async () => {
  const { app, service } = setup();

  const response = await request(app)
    .get("/api/conversations/invalid-id/messages")
    .set("Cookie", cookie);

  expect(response.status).toBe(400);
  expect(service.getMessages).not.toHaveBeenCalled();
});
