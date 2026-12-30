import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const cachedChrome = path.join(
  os.homedir(),
  ".cache/ms-playwright/chromium-1260/chrome-linux64/chrome",
);

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    headless: true,
    launchOptions: fs.existsSync(cachedChrome) ? { executablePath: cachedChrome } : undefined,
  },
  reporter: "list",
});
