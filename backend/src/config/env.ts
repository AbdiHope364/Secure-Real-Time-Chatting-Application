const isProduction = process.env.NODE_ENV === "production";

function requireSecret(name: string, devFallback: string): string {
  const value = process.env[name];
  if (value && value.length >= 16) {
    return value;
  }
  if (isProduction) {
    throw new Error(`${name} must be set to a strong secret (>= 16 characters) in production`);
  }
  return devFallback;
}

export function parseCorsOrigins(raw?: string): string[] {
  const value = raw ?? process.env.CORS_ORIGIN ?? "http://localhost:3000";
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction,
  port: Number(process.env.PORT) || 4000,
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  corsOrigins: parseCorsOrigins(),
  jwtAccessSecret: requireSecret("JWT_ACCESS_SECRET", "dev-only-access-secret-change-me"),
  jwtRefreshSecret: requireSecret("JWT_REFRESH_SECRET", "dev-only-refresh-secret-change-me"),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? "15m",
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? "7d",
  refreshCookieName: "securechat_refresh",
  refreshTtlMs: 7 * 24 * 60 * 60 * 1000,
} as const;
