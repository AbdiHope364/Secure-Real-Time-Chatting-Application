import { Router } from "express";
import {
  addGroupMemberSchema,
  createDirectConversationSchema,
  createGroupSchema,
  setGroupMemberRoleSchema,
} from "@securechat/shared";
import { z } from "zod";
import { authenticate } from "../../middleware/authenticate";
import { requireSameOrigin } from "../../middleware/csrf";
import type { AuthService } from "../auth/auth.service";
import {
  ConversationForbiddenError,
  ConversationConflictError,
  ConversationNotFoundError,
  ConversationsService,
  GroupMemberLimitError,
  InvalidConversationError,
  LastGroupAdminError,
} from "./conversations.service";

const conversationIdSchema = z.string().cuid();
const historyQuerySchema = z.object({
  before: z.string().cuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
}).strict();

function sendConversationError(error: unknown, res: import("express").Response, next: import("express").NextFunction) {
  if (error instanceof ConversationNotFoundError) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  if (error instanceof ConversationForbiddenError) {
    res.status(403).json({ error: "Group administrator access required" });
    return;
  }
  if (error instanceof ConversationConflictError) {
    res.status(409).json({ error: "The group changed while processing this request" });
    return;
  }
  if (error instanceof GroupMemberLimitError) {
    res.status(409).json({ error: "Group member limit reached" });
    return;
  }
  if (error instanceof InvalidConversationError) {
    res.status(400).json({ error: "Invalid conversation request" });
    return;
  }
  if (error instanceof LastGroupAdminError) {
    res.status(409).json({ error: "A group must have at least one active administrator" });
    return;
  }
  next(error);
}

export function conversationsRouter(service: ConversationsService, authService: AuthService) {
  const router = Router();
  router.use(authenticate(authService));
  router.use((req, res, next) => {
    if (req.auth?.role === "ADMIN") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    next();
  });

  router.get("/", async (req, res, next) => {
    try {
      res.status(200).json({ conversations: await service.listForUser(req.auth!.userId) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/direct", requireSameOrigin, async (req, res, next) => {
    const body = createDirectConversationSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid direct conversation request" });
      return;
    }
    try {
      const conversation = await service.createDirect(req.auth!.userId, body.data.userId);
      res.status(200).json({ conversation });
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.post("/groups", requireSameOrigin, async (req, res, next) => {
    const body = createGroupSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid group details" });
      return;
    }
    try {
      const conversation = await service.createGroup(
        req.auth!.userId,
        body.data.name,
        body.data.memberIds,
      );
      res.status(201).json({ conversation });
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.get("/:conversationId", async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    if (!conversationId.success) {
      res.status(400).json({ error: "Invalid conversation" });
      return;
    }
    try {
      const conversation = await service.getConversationDetails(
        req.auth!.userId,
        conversationId.data,
      );
      if (!conversation) {
        res.status(404).json({ error: "Conversation not found" });
        return;
      }
      res.status(200).json({ conversation });
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.get("/:conversationId/messages", async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    const query = historyQuerySchema.safeParse(req.query);
    if (!conversationId.success || !query.success) {
      res.status(400).json({ error: "Invalid message history request" });
      return;
    }
    try {
      res.status(200).json(await service.getMessages(
        req.auth!.userId,
        conversationId.data,
        query.data.before,
        query.data.limit,
      ));
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.post("/groups/:conversationId/members", requireSameOrigin, async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    const body = addGroupMemberSchema.safeParse(req.body);
    if (!conversationId.success || !body.success) {
      res.status(400).json({ error: "Invalid group membership request" });
      return;
    }
    try {
      await service.addGroupMember(req.auth!.userId, conversationId.data, body.data.userId);
      res.sendStatus(204);
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.delete("/groups/:conversationId/members/:userId", requireSameOrigin, async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    const userId = z.string().cuid().safeParse(req.params.userId);
    if (!conversationId.success || !userId.success) {
      res.status(400).json({ error: "Invalid group membership request" });
      return;
    }
    try {
      await service.removeGroupMember(req.auth!.userId, conversationId.data, userId.data);
      res.sendStatus(204);
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.patch("/groups/:conversationId/members/:userId/role", requireSameOrigin, async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    const userId = z.string().cuid().safeParse(req.params.userId);
    const body = setGroupMemberRoleSchema.safeParse(req.body);
    if (!conversationId.success || !userId.success || !body.success) {
      res.status(400).json({ error: "Invalid group role request" });
      return;
    }
    try {
      await service.setGroupMemberRole(req.auth!.userId, conversationId.data, userId.data, body.data.role);
      res.sendStatus(204);
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  router.delete("/groups/:conversationId/membership", requireSameOrigin, async (req, res, next) => {
    const conversationId = conversationIdSchema.safeParse(req.params.conversationId);
    if (!conversationId.success) {
      res.status(400).json({ error: "Invalid group membership request" });
      return;
    }
    try {
      await service.leaveGroup(req.auth!.userId, conversationId.data);
      res.sendStatus(204);
    } catch (error) {
      sendConversationError(error, res, next);
    }
  });

  return router;
}
