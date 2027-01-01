import { z } from "zod";

export const reportTargetTypeSchema = z.enum(["USER", "CONVERSATION", "MESSAGE"]);
export const reportCategorySchema = z.enum([
  "HARASSMENT",
  "SPAM",
  "INAPPROPRIATE_CONTENT",
  "IMPERSONATION",
  "OTHER",
]);
export const reportStatusSchema = z.enum(["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"]);

export const createReportSchema = z.object({
  targetType: reportTargetTypeSchema,
  targetUserId: z.string().cuid().optional(),
  targetConversationId: z.string().cuid().optional(),
  targetMessageId: z.string().cuid().optional(),
  category: reportCategorySchema,
  details: z.string().trim().max(500).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.targetType === "USER") {
    if (!value.targetUserId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetUserId"], message: "targetUserId is required" });
    }
    if (value.targetConversationId || value.targetMessageId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetType"], message: "Unexpected target fields for user report" });
    }
  }
  if (value.targetType === "CONVERSATION") {
    if (!value.targetConversationId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetConversationId"], message: "targetConversationId is required" });
    }
    if (value.targetUserId || value.targetMessageId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetType"], message: "Unexpected target fields for conversation report" });
    }
  }
  if (value.targetType === "MESSAGE") {
    if (!value.targetMessageId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetMessageId"], message: "targetMessageId is required" });
    }
    if (value.targetUserId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetUserId"], message: "Unexpected targetUserId for message report" });
    }
  }
});

export const updateReportSchema = z.object({
  status: reportStatusSchema,
  resolutionNote: z.string().trim().max(500).optional(),
}).strict();

export type ReportTargetTypeInput = z.infer<typeof reportTargetTypeSchema>;
export type ReportCategoryInput = z.infer<typeof reportCategorySchema>;
export type ReportStatusInput = z.infer<typeof reportStatusSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type UpdateReportInput = z.infer<typeof updateReportSchema>;
