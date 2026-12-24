import { z } from "zod";

const username = z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_]+$/, "Username may contain letters, numbers, and underscores only");

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1).max(80),
    username,
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
    acceptedDataCollectionNotice: z.literal(true),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();
