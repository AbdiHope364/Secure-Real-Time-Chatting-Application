import { AccountStatus, UserRole, type PrismaClient } from "@prisma/client";
import express from "express";
import request from "supertest";
import { describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { adminRouter } from "../src/modules/admin/admin.routes";
import { AdminService } from "../src/modules/admin/admin.service";
import type { AuthService } from "../src/modules/auth/auth.service";

const ADMIN_ID = "c1111111111111111111111111";
const MOD_ID = "c1999999999999999999999999";
const USER_ID = "c2222222222222222222222222";
const CONV_ID = "c3333333333333333333333333";
const MSG_ID = "c4444444444444444444444444";
const SESSION_ID = "c5555555555555555555555555";
const cookie = `${env.SESSION_COOKIE_NAME}=valid-token`;

function makeAuthService(role: UserRole = UserRole.ADMIN, userId = ADMIN_ID) {
  return {
    validateSession: vi.fn(async () => ({
      sessionId: SESSION_ID,
      userId,
      username: role === UserRole.ADMIN ? "rootadmin" : role === UserRole.MODERATOR ? "moduser" : "memberuser",
      role,
      expiresAt: new Date(Date.now() + 60_000),
    })),
    disconnectUserSessions: vi.fn(),
    disconnectSession: vi.fn(),
  } as unknown as AuthService & {
    disconnectUserSessions: ReturnType<typeof vi.fn>;
    disconnectSession: ReturnType<typeof vi.fn>;
  };
}

describe("admin routes & privacy boundaries", () => {
  test("rejects unauthenticated and non-admin callers, and enforces CSRF origin on mutations", async () => {
    const db = {} as unknown as PrismaClient;

    const userApp = express();
    userApp.use(express.json());
    userApp.use("/api/admin", adminRouter(new AdminService(db, makeAuthService(UserRole.USER, USER_ID)), makeAuthService(UserRole.USER, USER_ID)));

    const unauth = await request(userApp).get("/api/admin/overview");
    expect(unauth.status).toBe(401);

    const regularUser = await request(userApp).get("/api/admin/overview").set("Cookie", cookie);
    expect(regularUser.status).toBe(403);

    const modAuth = makeAuthService(UserRole.MODERATOR, MOD_ID);
    const modApp = express();
    modApp.use(express.json());
    modApp.use("/api/admin", adminRouter(new AdminService(db, modAuth), modAuth));
    const moderator = await request(modApp).get("/api/admin/overview").set("Cookie", cookie);
    expect(moderator.status).toBe(403);

    const adminAuth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const adminApp = express();
    adminApp.use(express.json());
    adminApp.use("/api/admin", adminRouter(new AdminService(db, adminAuth), adminAuth));
    const badOrigin = await request(adminApp)
      .patch("/api/admin/settings")
      .set("Cookie", cookie)
      .set("Origin", "https://evil.example")
      .send({ maintenanceMode: true });
    expect(badOrigin.status).toBe(403);
  });

  test("removes all admin conversation and message endpoints and blocks admins/moderators from reading other users' conversations", async () => {
    const messageFindMany = vi.fn();
    const conversationFindUnique = vi.fn();
    const db = {
      platformSetting: {
        findUnique: vi.fn().mockResolvedValue({
          registrationEnabled: true,
          maintenanceMode: false,
          maintenanceMessage: null,
        }),
      },
      conversationMember: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      conversation: {
        findUnique: conversationFindUnique,
      },
      message: {
        findMany: messageFindMany,
      },
    };

    const adminAuth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const adminApp = createApp(adminAuth, { db: db as never });

    expect((await request(adminApp).get("/api/admin/conversations").set("Cookie", cookie)).status).toBe(404);
    expect((await request(adminApp).get(`/api/admin/conversations/${CONV_ID}`).set("Cookie", cookie)).status).toBe(404);
    expect((await request(adminApp).patch(`/api/admin/conversations/${CONV_ID}`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ name: "Renamed" })).status).toBe(404);
    expect((await request(adminApp).post(`/api/admin/conversations/${CONV_ID}/members`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ userId: USER_ID })).status).toBe(404);
    expect((await request(adminApp).patch(`/api/admin/conversations/${CONV_ID}/members/${USER_ID}/role`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ role: "ADMIN" })).status).toBe(404);
    expect((await request(adminApp).delete(`/api/admin/conversations/${CONV_ID}/members/${USER_ID}`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN)).status).toBe(404);
    expect((await request(adminApp).delete(`/api/admin/conversations/${CONV_ID}`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN)).status).toBe(404);
    expect((await request(adminApp).delete(`/api/admin/messages/${MSG_ID}`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN)).status).toBe(404);

    // Admin has no chat, group chat, or conversation access
    expect((await request(adminApp).get("/api/conversations").set("Cookie", cookie)).status).toBe(404);
    expect((await request(adminApp).post("/api/conversations/direct").set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ userId: USER_ID })).status).toBe(404);
    expect((await request(adminApp).post("/api/conversations/groups").set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ name: "G", memberIds: [USER_ID] })).status).toBe(404);

    // Admins and moderators must not be able to read other users' private conversations
    expect((await request(adminApp).get(`/api/conversations/${CONV_ID}`).set("Cookie", cookie)).status).toBe(404);
    expect((await request(adminApp).get(`/api/conversations/${CONV_ID}/messages`).set("Cookie", cookie)).status).toBe(404);

    const modAuth = makeAuthService(UserRole.MODERATOR, MOD_ID);
    const modApp = createApp(modAuth, { db: db as never });
    expect((await request(modApp).get(`/api/conversations/${CONV_ID}`).set("Cookie", cookie)).status).toBe(404);
    expect((await request(modApp).get(`/api/conversations/${CONV_ID}/messages`).set("Cookie", cookie)).status).toBe(404);

    expect(conversationFindUnique).not.toHaveBeenCalled();
    expect(messageFindMany).not.toHaveBeenCalled();
  });

  test("overview and user inspector never return message content, conversation lists, or participant lists", async () => {
    const db = {
      user: {
        count: vi.fn().mockResolvedValue(2),
        findUnique: vi.fn().mockResolvedValue({
          id: USER_ID,
          fullName: "Bob Member",
          username: "bob",
          email: "bob@example.com",
          role: UserRole.USER,
          accountStatus: AccountStatus.ACTIVE,
          suspendedAt: null,
          suspendedReason: null,
          deletionRequestedAt: null,
          deletionDueAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          profile: { bio: "Hello", avatarFile: null },
          privacy: {
            profileVisibility: "NOBODY",
            readReceipts: false,
            onlineVisibility: "NOBODY",
            lastSeen: "NOBODY",
            messageRequests: "NOBODY",
            searchableByName: false,
          },
          sessions: [],
          reportsAgainst: [],
        }),
      },
      session: { count: vi.fn().mockResolvedValue(1) },
      passwordResetToken: { count: vi.fn().mockResolvedValue(2) },
      report: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      usernameReservation: { count: vi.fn().mockResolvedValue(0) },
      platformSetting: {
        findUnique: vi.fn().mockResolvedValue({
          id: "default",
          registrationEnabled: true,
          maintenanceMode: false,
          maintenanceMessage: null,
          maxGroupMembers: 50,
          updatedById: null,
          updatedAt: new Date(),
        }),
      },
      adminAuditLog: { findMany: vi.fn().mockResolvedValue([]) },
    };

    const adminAuth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const app = createApp(adminAuth, { db: db as never });

    const overviewRes = await request(app).get("/api/admin/overview").set("Cookie", cookie);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body).not.toHaveProperty("conversations");
    expect(overviewRes.body).not.toHaveProperty("messages");

    const userRes = await request(app).get(`/api/admin/users/${USER_ID}`).set("Cookie", cookie);
    expect(userRes.status).toBe(200);
    expect(userRes.body.user).not.toHaveProperty("conversations");
    expect(userRes.body.user).not.toHaveProperty("conversationMemberships");
    expect(userRes.body.user).not.toHaveProperty("messages");
  });

  test("prevents self-demotion and demoting the last active administrator, while allowing valid role changes with audit log", async () => {
    const auditCreate = vi.fn().mockResolvedValue({ id: "audit-1" });
    const userUpdate = vi.fn().mockResolvedValue({
      id: USER_ID,
      username: "bob",
      role: UserRole.MODERATOR,
      accountStatus: AccountStatus.ACTIVE,
    });

    const tx = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === USER_ID
            ? { id: USER_ID, username: "bob", role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE }
            : null,
        ),
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1),
        update: userUpdate,
      },
      adminAuditLog: { create: auditCreate },
    };
    const db = {
      $transaction: vi.fn(async (op: (client: typeof tx) => Promise<unknown>) => op(tx)),
    } as unknown as PrismaClient;

    const auth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRouter(new AdminService(db, auth), auth));

    const selfDemote = await request(app)
      .patch(`/api/admin/users/${ADMIN_ID}/role`)
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({ role: "USER" });
    expect(selfDemote.status).toBe(409);

    const lastAdmin = await request(app)
      .patch(`/api/admin/users/${USER_ID}/role`)
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({ role: "MODERATOR" });
    expect(lastAdmin.status).toBe(409);

    const allowed = await request(app)
      .patch(`/api/admin/users/${USER_ID}/role`)
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({ role: "MODERATOR" });
    expect(allowed.status).toBe(200);
    expect(allowed.body.user.role).toBe(UserRole.MODERATOR);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "USER_ROLE_CHANGED",
        targetType: "USER",
        targetId: USER_ID,
      }),
    }));
  });

  test("suspends an account, revokes active sessions and reset tokens, writes audit log, and disconnects sockets", async () => {
    const auditCreate = vi.fn().mockResolvedValue({ id: "audit-2" });
    const sessionUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const tokenUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: USER_ID,
          username: "bob",
          role: UserRole.USER,
          accountStatus: AccountStatus.ACTIVE,
        }),
        count: vi.fn().mockResolvedValue(1),
        update: vi.fn().mockResolvedValue({
          id: USER_ID,
          username: "bob",
          accountStatus: AccountStatus.SUSPENDED,
          suspendedAt: new Date(),
          suspendedReason: "Abusive spam",
        }),
      },
      session: { updateMany: sessionUpdateMany },
      passwordResetToken: { updateMany: tokenUpdateMany },
      adminAuditLog: { create: auditCreate },
    };
    const db = {
      $transaction: vi.fn(async (op: (client: typeof tx) => Promise<unknown>) => op(tx)),
    } as unknown as PrismaClient;

    const auth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRouter(new AdminService(db, auth), auth));

    const res = await request(app)
      .post(`/api/admin/users/${USER_ID}/suspend`)
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({ reason: "Abusive spam" });

    expect(res.status).toBe(200);
    expect(res.body.user.accountStatus).toBe(AccountStatus.SUSPENDED);
    expect(sessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(tokenUpdateMany).toHaveBeenCalledTimes(1);
    expect(auth.disconnectUserSessions).toHaveBeenCalledWith(USER_ID);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "USER_SUSPENDED",
        targetId: USER_ID,
      }),
    }));
  });

  test("enforces registrationEnabled and maintenanceMode in createApp while keeping ADMIN and health accessible", async () => {
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
      platformSetting: {
        findUnique: vi.fn().mockResolvedValue({
          registrationEnabled: false,
          maintenanceMode: true,
          maintenanceMessage: "Down for maintenance",
        }),
      },
      conversationMember: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: {
        count: vi.fn().mockResolvedValue(1),
      },
      session: {
        count: vi.fn().mockResolvedValue(1),
      },
      passwordResetToken: {
        count: vi.fn().mockResolvedValue(0),
      },
      report: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      usernameReservation: {
        count: vi.fn().mockResolvedValue(0),
      },
      adminAuditLog: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    const userAuth = makeAuthService(UserRole.USER, USER_ID);
    const appForUser = createApp(userAuth, { db: db as never });

    const health = await request(appForUser).get("/health");
    expect(health.status).toBe(200);

    const statusRes = await request(appForUser).get("/api/platform/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({
      registrationEnabled: false,
      maintenanceMode: true,
      maintenanceMessage: "Down for maintenance",
    });

    const userChatsDuringMaint = await request(appForUser)
      .get("/api/conversations")
      .set("Cookie", cookie);
    expect(userChatsDuringMaint.status).toBe(503);
    expect(userChatsDuringMaint.body.error).toBe("Down for maintenance");

    const adminAuth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const appForAdmin = createApp(adminAuth, { db: db as never });

    // Admin has no access to chat features even when bypassing maintenance
    const adminChatsDuringMaint = await request(appForAdmin)
      .get("/api/conversations")
      .set("Cookie", cookie);
    expect(adminChatsDuringMaint.status).toBe(404);

    const adminReportsDuringMaint = await request(appForAdmin)
      .get("/api/reports")
      .set("Cookie", cookie);
    expect(adminReportsDuringMaint.status).toBe(200);

    const adminOverviewDuringMaint = await request(appForAdmin)
      .get("/api/admin/overview")
      .set("Cookie", cookie);
    expect(adminOverviewDuringMaint.status).toBe(200);

    const disabledRegDb = {
      ...db,
      platformSetting: {
        findUnique: vi.fn().mockResolvedValue({
          registrationEnabled: false,
          maintenanceMode: false,
          maintenanceMessage: null,
        }),
      },
    };
    const appRegDisabled = createApp(userAuth, { db: disabledRegDb as never });
    const reg = await request(appRegDisabled)
      .post("/api/auth/register")
      .set("Origin", env.APP_ORIGIN)
      .send({
        fullName: "New User",
        username: "new_user_1",
        email: "newuser@example.com",
        password: "correct horse battery",
        acceptedDataCollectionNotice: true,
      });
    expect(reg.status).toBe(403);
  });

  test("supports revoking all non-admin sessions and purging expired username reservations with audit logs", async () => {
    const auditCreate = vi.fn().mockResolvedValue({ id: "audit-maint" });
    const sessionFindMany = vi.fn().mockResolvedValue([{ userId: USER_ID }]);
    const sessionUpdateMany = vi.fn().mockResolvedValue({ count: 3 });
    const reservationDeleteMany = vi.fn().mockResolvedValue({ count: 2 });

    const tx = {
      session: {
        findMany: sessionFindMany,
        updateMany: sessionUpdateMany,
      },
      usernameReservation: {
        deleteMany: reservationDeleteMany,
      },
      adminAuditLog: {
        create: auditCreate,
      },
    };
    const db = {
      $transaction: vi.fn(async (op: (client: typeof tx) => Promise<unknown>) => op(tx)),
    } as unknown as PrismaClient;

    const auth = makeAuthService(UserRole.ADMIN, ADMIN_ID);
    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRouter(new AdminService(db, auth), auth));

    const lockdownRes = await request(app)
      .post("/api/admin/maintenance/revoke-non-admin-sessions")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN);
    expect(lockdownRes.status).toBe(200);
    expect(lockdownRes.body).toEqual({ revokedCount: 3, affectedUsers: 1 });
    expect(auth.disconnectUserSessions).toHaveBeenCalledWith(USER_ID);
    expect(auth.disconnectUserSessions).not.toHaveBeenCalledWith(ADMIN_ID);

    const purgeRes = await request(app)
      .post("/api/admin/maintenance/purge-expired-reservations")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN);
    expect(purgeRes.status).toBe(200);
    expect(purgeRes.body).toEqual({ deletedCount: 2 });
    expect(auditCreate).toHaveBeenCalledTimes(2);
  });
});
