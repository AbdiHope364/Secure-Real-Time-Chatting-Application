import nextEnv from "@next/env";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const webDirectory = dirname(fileURLToPath(import.meta.url));
const { loadEnvConfig } = nextEnv;
const isDev = process.env.NODE_ENV !== "production";

// Local development configuration is shared at the monorepo root. Environment
// values supplied by the deployment environment take precedence over this file.
// Force-reload because Next.js calls loadEnvConfig(apps/web) before loading this config.
loadEnvConfig(resolve(webDirectory, "../.."), isDev, console, true);
function getWebSocketOrigin() {
  const appOrigin = process.env.APP_ORIGIN;
  if (!appOrigin) return isDev ? "ws:" : "";

  const origin = new URL(appOrigin);
  if (!["http:", "https:"].includes(origin.protocol)) {
    throw new Error("APP_ORIGIN must use HTTP or HTTPS");
  }
  return `${origin.protocol === "https:" ? "wss:" : "ws:"}//${origin.host}`;
}

const webSocketOrigin = getWebSocketOrigin();
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${webSocketOrigin ? ` ${webSocketOrigin}` : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: csp },
];

function getInternalApiUrl() {
  const value = process.env.INTERNAL_API_URL;

  if (!value) {
    throw new Error("INTERNAL_API_URL is required to proxy /api requests");
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("INTERNAL_API_URL must be a valid HTTP(S) origin");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("INTERNAL_API_URL must be a plain HTTP(S) origin without credentials");
  }

  return url.origin;
}

const internalApiUrl = getInternalApiUrl();

/** @type {import("next").NextConfig} */
const defaultDistDir = process.env.NODE_ENV === "production" ? ".next" : ".next-dev";

const nextConfig = {
  output: "standalone",
  outputFileTracingRoot: resolve(webDirectory, "../.."),
  // Keep development's incrementally compiled artifacts separate from a
  // production build. `next dev` and `next build` emit incompatible server
  // runtimes, so sharing `.next` can leave old route chunks behind.
  distDir: process.env.NEXT_DIST_DIR || defaultDistDir,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${internalApiUrl}/api/:path*`,
      },
      {
        source: "/socket.io",
        destination: `${internalApiUrl}/socket.io`,
      },
      {
        source: "/socket.io/:path*",
        destination: `${internalApiUrl}/socket.io/:path*`,
      },
    ];
  },
};

export default nextConfig;
