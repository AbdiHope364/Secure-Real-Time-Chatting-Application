import { z } from "zod";

const username = z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_]+$/, "Username may contain letters, numbers, and underscores only");
const email = z.string().trim().email().max(254);
const loginIdentifier = z.union([email, username]);
export const passwordSchema = z.string().min(8).max(128);

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1).max(80),
    username,
    email,
    password: passwordSchema,
    acceptedDataCollectionNotice: z.literal(true),
  })
  .strict();

export const loginSchema = z
  .union([
    z.object({ identifier: loginIdentifier, password: z.string().min(1).max(128) }).strict(),
    // Keep existing email-only clients working while the frontend moves to
    // the identifier field.
    z.object({ email, password: z.string().min(1).max(128) }).strict(),
  ])
  .transform((input) => ({
    identifier: "identifier" in input ? input.identifier : input.email,
    password: input.password,
  }));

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

export const passwordResetRequestSchema = z
  .object({ email })
  .strict();

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid reset token"),
    newPassword: passwordSchema,
  })
  .strict();

export const accountDeletionRequestSchema = z
  .object({ currentPassword: z.string().min(1).max(128) })
  .strict();

export const accountDeletionCancelSchema = z
  .object({
    email,
    password: z.string().min(1).max(128),
    confirmCancellation: z.literal(true),
  })
  .strict();
