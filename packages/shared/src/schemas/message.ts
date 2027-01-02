import { z } from "zod";

export const sendMessageSchema = z.object({
  conversationId: z.string().cuid(),
  clientMessageId: z.string().uuid(),
  content: z.string().trim().min(1).max(2000),
}).strict();

export const conversationRoomSchema = z.object({
  conversationId: z.string().cuid(),
}).strict();

export const messageReceiptSchema = z.object({
  messageId: z.string().cuid(),
}).strict();

export const createDirectConversationSchema = z.object({
  userId: z.string().cuid(),
}).strict();

export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(60),
  memberIds: z.array(z.string().cuid()).min(1).max(49),
}).strict().refine(({ memberIds }) => new Set(memberIds).size === memberIds.length, {
  message: "Group members must be unique",
  path: ["memberIds"],
});

export const addGroupMemberSchema = z.object({
  userId: z.string().cuid(),
}).strict();

export const setGroupMemberRoleSchema = z.object({
  role: z.enum(["ADMIN", "MEMBER"]),
}).strict();
