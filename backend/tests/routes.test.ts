import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { signAccessToken } from "../src/utils/jwt.js";

describe("REST routes auth & validation", () => {
  let server: http.Server;
  let baseUrl: string;
  const authHeader = {
    Authorization: `Bearer ${signAccessToken({
      sub: "user_1",
      email: "alice@example.com",
      username: "alice",
      role: "USER",
    })}`,
    "Content-Type": "application/json",
  };

  beforeAll(async () => {
    server = http.createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("requires authentication on all users, blocks, conversations, and messages endpoints", async () => {
    const endpoints: Array<[string, string]> = [
      ["POST", "/api/auth/change-password"],
      ["GET", "/api/users"],
      ["PATCH", "/api/users/me"],
      ["GET", "/api/users/u2"],
      ["GET", "/api/blocks"],
      ["POST", "/api/blocks/u2"],
      ["DELETE", "/api/blocks/u2"],
      ["GET", "/api/conversations"],
      ["POST", "/api/conversations"],
      ["GET", "/api/conversations/c1"],
      ["POST", "/api/conversations/c1/read"],
      ["GET", "/api/conversations/c1/messages"],
      ["POST", "/api/conversations/c1/messages"],
      ["PATCH", "/api/messages/m1"],
      ["DELETE", "/api/messages/m1"],
      ["GET", "/api/sessions"],
      ["DELETE", "/api/sessions"],
      ["DELETE", "/api/sessions/s1"],
      ["GET", "/api/privacy/consents"],
      ["POST", "/api/privacy/consents"],
      ["DELETE", "/api/privacy/consents/v1"],
      ["GET", "/api/privacy/export"],
      ["DELETE", "/api/privacy/account"],
      ["POST", "/api/reports"],
      ["GET", "/api/reports/mine"],
      ["GET", "/api/reports"],
      ["PATCH", "/api/reports/r1"],
      ["GET", "/api/audit"],
    ];

    for (const [method, path] of endpoints) {
      const res = await fetch(`${baseUrl}${path}`, { method });
      expect(res.status, `${method} ${path} should return 401`).toBe(401);
    }
  });

  it("enforces moderator/admin roles on reports queue and audit logs", async () => {
    const auditAsUser = await fetch(`${baseUrl}/api/audit`, { headers: authHeader });
    expect(auditAsUser.status).toBe(403);

    const reportsAsUser = await fetch(`${baseUrl}/api/reports`, { headers: authHeader });
    expect(reportsAsUser.status).toBe(403);

    const updateReportAsUser = await fetch(`${baseUrl}/api/reports/r1`, {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ status: "RESOLVED" }),
    });
    expect(updateReportAsUser.status).toBe(403);
  });

  it("validates request bodies before touching the database", async () => {
    const emptyDisplayName = await fetch(`${baseUrl}/api/users/me`, {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ displayName: "   " }),
    });
    expect(emptyDisplayName.status).toBe(400);

    const selfBlock = await fetch(`${baseUrl}/api/blocks/user_1`, {
      method: "POST",
      headers: authHeader,
    });
    expect(selfBlock.status).toBe(400);

    const groupWithoutTitle = await fetch(`${baseUrl}/api/conversations`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ isGroup: true, memberIds: ["user_2"] }),
    });
    expect(groupWithoutTitle.status).toBe(400);

    const selfOnlyConversation = await fetch(`${baseUrl}/api/conversations`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ isGroup: false, memberIds: ["user_1"] }),
    });
    expect(selfOnlyConversation.status).toBe(400);

    const tooManyDirectMembers = await fetch(`${baseUrl}/api/conversations`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ isGroup: false, memberIds: ["user_2", "user_3"] }),
    });
    expect(tooManyDirectMembers.status).toBe(400);

    const emptyMessage = await fetch(`${baseUrl}/api/conversations/c1/messages`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ content: "   " }),
    });
    expect(emptyMessage.status).toBe(400);

    const emptyEdit = await fetch(`${baseUrl}/api/messages/m1`, {
      method: "PATCH",
      headers: authHeader,
      body: JSON.stringify({ content: "" }),
    });
    expect(emptyEdit.status).toBe(400);

    const emptyConsent = await fetch(`${baseUrl}/api/privacy/consents`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ policyVersion: "  " }),
    });
    expect(emptyConsent.status).toBe(400);

    const targetlessReport = await fetch(`${baseUrl}/api/reports`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ reason: "Spam" }),
    });
    expect(targetlessReport.status).toBe(400);

    const selfReport = await fetch(`${baseUrl}/api/reports`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({ reportedUserId: "user_1", reason: "Testing" }),
    });
    expect(selfReport.status).toBe(400);

    const samePassword = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({
        currentPassword: "Password123!",
        newPassword: "Password123!",
      }),
    });
    expect(samePassword.status).toBe(400);
  });
});
