import { existsSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

const envCandidates = [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")];
const envPath = envCandidates.find(existsSync);

if (envPath) {
  dotenv.config({ path: envPath });
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .url("DATABASE_URL must be a valid PostgreSQL connection URL")
    .refine((value) => new URL(value).protocol === "postgresql:", {
      message: "DATABASE_URL must use the postgresql:// protocol",
    }),
  APP_ORIGIN: z
    .string()
    .url("APP_ORIGIN must be a valid URL")
    .transform((value) => {
      const url = new URL(value);
      if (url.origin === "null" || url.pathname !== "/" || url.search || url.hash) {
        throw new Error("APP_ORIGIN must contain only a web origin");
      }
      return url.origin;
    })
    .default("http://localhost:3000"),
  SESSION_COOKIE_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/, "SESSION_COOKIE_NAME may contain only letters, numbers, underscores, and hyphens")
    .default("securechat_session"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 31).default(24 * 7),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),
  TRUST_PROXY: z
    .enum(["false", "1"])
    .default("false")
    .transform((value) => (value === "1" ? 1 : false)),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `- ${issue.message}`).join("\n");
  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const env = parsed.data;
