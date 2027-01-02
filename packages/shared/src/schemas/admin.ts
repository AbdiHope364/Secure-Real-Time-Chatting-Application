import { z } from "zod";

export const userRoleSchema = z.enum(["USER", "MODERATOR", "ADMIN"]);
export const accountStatusSchema = z.enum([
  "ACTIVE",
  "SUSPENDED",
  "PENDING_DELETION",
  "FINALIZING",
]);

export const updateUserRoleSchema = z.object({
  role: userRoleSchema,
}).strict();

export const suspendUserSchema = z.object({
  reason: z.string().trim().min(3).max(240),
}).strict();

export const updatePlatformSettingsSchema = z.object({
  registrationEnabled: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().trim().max(240).nullable().optional(),
  maxGroupMembers: z.number().int().min(2).max(250).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "At least one platform setting is required",
});

export type UserRoleValue = z.infer<typeof userRoleSchema>;
export type AccountStatusValue = z.infer<typeof accountStatusSchema>;
export type UpdatePlatformSettingsInput = z.infer<typeof updatePlatformSettingsSchema>;
