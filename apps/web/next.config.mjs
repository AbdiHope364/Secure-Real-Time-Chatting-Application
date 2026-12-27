import nextEnv from "@next/env";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const webDirectory = dirname(fileURLToPath(import.meta.url));
const { loadEnvConfig } = nextEnv;

// Local development configuration is shared at the monorepo root. Environment
// values supplied by the deployment environment take precedence over this file.
loadEnvConfig(resolve(webDirectory, "../.."));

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
const nextConfig = {
  // Keep development's incrementally compiled artifacts separate from a
  // production build. `next dev` and `next build` emit incompatible server
  // runtimes, so sharing `.next` can leave old route chunks behind.
  distDir: process.env.NODE_ENV === "production" ? ".next" : ".next-dev",
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${internalApiUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
