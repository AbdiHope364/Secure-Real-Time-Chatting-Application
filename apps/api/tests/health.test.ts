import express from "express";
import { once } from "node:events";
import { describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app";

async function withServer<T>(
  app: express.Express,
  action: (baseUrl: string) => Promise<T>,
) {
  const server = app.listen(0);
  await once(server, "listening");

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not bind to a TCP port");
  }

  try {
    return await action(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
  }
}

const authStub = {
  register: vi.fn(),
  authenticate: vi.fn(),
  createSession: vi.fn(),
  validateSession: vi.fn(),
  revokeSession: vi.fn(),
  listActiveSessions: vi.fn(),
  revokeUserSession: vi.fn(),
  changePassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn(),
  requestAccountDeletion: vi.fn(),
  cancelAccountDeletion: vi.fn(),
};

describe("health endpoint", () => {
  test("returns 200 when the database is connected", async () => {
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    };

    const app = createApp(authStub as never, { db: db as never });

    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/health`);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        status: "ok",
        database: "connected",
      });
      expect(db.$queryRaw).toHaveBeenCalledOnce();
    });
  });

  test("returns 503 when the database is unavailable", async () => {
    const db = {
      $queryRaw: vi.fn().mockRejectedValue(new Error("Database unavailable")),
    };

    const app = createApp(authStub as never, { db: db as never });

    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/health`);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        status: "error",
        database: "disconnected",
      });
    });
  });

  test("supports the /api/health alias", async () => {
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    };

    const app = createApp(authStub as never, { db: db as never });

    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/health`);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        status: "ok",
        database: "connected",
      });
    });
  });
});
