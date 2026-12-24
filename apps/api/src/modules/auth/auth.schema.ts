import { z } from "zod";

const username = z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_]+$/, "Username may contain letters, numbers, and underscores only");
export const passwordSchema = z.string().min(12).max(128);

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1).max(80),
    username,
    email: z.string().trim().email().max(254),
    password: passwordSchema,
    acceptedDataCollectionNotice: z.literal(true),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .strict()
  .refine(({ currentPassword, newPassword }) => currentPassword !== newPassword, {
    message: "New password must differ from the current password",
    path: ["newPassword"],
  });
