import { AccountStatus, ReportCategory, ReportStatus, ReportTargetType, UserRole, type PrismaClient } from "@prisma/client";
import express from "express";
import request from "supertest";
import { describe, expect, test, vi } from "vitest";
import { env } from "../src/config/env";
import type { AuthService } from "../src/modules/auth/auth.service";
import { reportsRouter } from "../src/modules/reports/reports.routes";
import { ReportsService } from "../src/modules/reports/reports.service";

const REPORTER_ID = "c1111111111111111111111111";
const TARGET_USER_ID = "c2222222222222222222222222";
const CONV_ID = "c3333333333333333333333333";
const OTHER_CONV_ID = "c3999999999999999999999999";
const MSG_ID = "c4444444444444444444444444";
const REPORT_ID = "c5555555555555555555555555";
const cookie = `${env.SESSION_COOKIE_NAME}=valid-token`;

function makeAuthService(role: UserRole, userId = REPORTER_ID) {
  return {
    validateSession: vi.fn(async () => ({
      sessionId: "sess-1",
      userId,
      username: role === UserRole.USER ? "alice" : "mod_jane",
      role,
      expiresAt: new Date(Date.now() + 60_000),
    })),
  } as unknown as AuthService;
}

describe("reports routes", () => {
  test("prevents self-reporting, non-member conversation reports, and reporting messages outside the user's conversations", async () => {
    const createReport = vi.fn();
    const db = {
      user: { findFirst: vi.fn() },
      message: {
        findUnique: vi.fn().mockResolvedValue({
          id: MSG_ID,
          conversationId: OTHER_CONV_ID,
          senderId: TARGET_USER_ID,
        }),
      },
      conversationMember: {
        findFirst: vi.fn(async ({ where }: { where: { conversationId: string } }) =>
          where.conversationId === CONV_ID ? { conversationId: CONV_ID } : null,
        ),
      },
      report: { create: createReport },
    } as unknown as PrismaClient;

    const auth = makeAuthService(UserRole.USER);
    const app = express();
    app.use(express.json());
    app.use("/api/reports", reportsRouter(new ReportsService(db), auth));

    const unauth = await request(app).post("/api/reports").send({});
    expect(unauth.status).toBe(401);

    const selfReport = await request(app)
      .post("/api/reports")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({
        targetType: ReportTargetType.USER,
        targetUserId: REPORTER_ID,
        category: ReportCategory.HARASSMENT,
      });
    expect(selfReport.status).toBe(400);

    const nonMemberConv = await request(app)
      .post("/api/reports")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({
        targetType: ReportTargetType.CONVERSATION,
        targetConversationId: OTHER_CONV_ID,
        category: ReportCategory.SPAM,
      });
    expect(nonMemberConv.status).toBe(404);

    // User does NOT belong to OTHER_CONV_ID where MSG_ID lives
    const nonMemberMsg = await request(app)
      .post("/api/reports")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({
        targetType: ReportTargetType.MESSAGE,
        targetMessageId: MSG_ID,
        category: ReportCategory.HARASSMENT,
      });
    expect(nonMemberMsg.status).toBe(404);

    // User belongs to CONV_ID, but tries to smuggle MSG_ID from OTHER_CONV_ID
    const mismatchedConvMsg = await request(app)
      .post("/api/reports")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({
        targetType: ReportTargetType.MESSAGE,
        targetConversationId: CONV_ID,
        targetMessageId: MSG_ID,
        category: ReportCategory.HARASSMENT,
      });
    expect(mismatchedConvMsg.status).toBe(404);
    expect(createReport).not.toHaveBeenCalled();
  });

  test("submits a valid message report only after verifying conversation membership and message ownership", async () => {
    const createReport = vi.fn().mockResolvedValue({
      id: REPORT_ID,
      targetType: ReportTargetType.MESSAGE,
      category: ReportCategory.HARASSMENT,
      status: ReportStatus.OPEN,
      createdAt: new Date(),
    });
    const db = {
      message: {
        findUnique: vi.fn().mockResolvedValue({
          id: MSG_ID,
          conversationId: CONV_ID,
          senderId: TARGET_USER_ID,
        }),
      },
      conversationMember: {
        findFirst: vi.fn().mockResolvedValue({ conversationId: CONV_ID }),
      },
      report: { create: createReport },
    } as unknown as PrismaClient;

    const auth = makeAuthService(UserRole.USER);
    const app = express();
    app.use(express.json());
    app.use("/api/reports", reportsRouter(new ReportsService(db), auth));

    const res = await request(app)
      .post("/api/reports")
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({
        targetType: ReportTargetType.MESSAGE,
        targetConversationId: CONV_ID,
        targetMessageId: MSG_ID,
        category: ReportCategory.HARASSMENT,
        details: "Repeated unwanted messages",
      });

    expect(res.status).toBe(201);
    expect(createReport).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        reporterId: REPORTER_ID,
        targetType: ReportTargetType.MESSAGE,
        targetMessageId: MSG_ID,
        targetConversationId: CONV_ID,
        targetUserId: TARGET_USER_ID,
      }),
    }));
  });

  test("queue listing omits message text and conversation details, while viewing a single report returns only that reported message and logs the view without copying message text", async () => {
    const secretMessageText = "Private message text that must never appear in audit logs";
    const secretDetails = "Sensitive reporter context";
    const auditCreate = vi.fn().mockResolvedValue({ id: "audit-view-1" });
    const messageFindMany = vi.fn();

    const db = {
      report: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: REPORT_ID,
            targetType: ReportTargetType.MESSAGE,
            targetMessageId: MSG_ID,
            details: secretDetails,
            category: ReportCategory.HARASSMENT,
            status: ReportStatus.OPEN,
            resolutionNote: null,
            reviewedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            reporter: { id: REPORTER_ID, username: "alice" },
            targetUser: {
              id: TARGET_USER_ID,
              username: "bob",
              accountStatus: AccountStatus.ACTIVE,
              role: UserRole.USER,
            },
            reviewedBy: null,
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn().mockResolvedValue({
          id: REPORT_ID,
          reporterId: REPORTER_ID,
          targetType: ReportTargetType.MESSAGE,
          targetUserId: TARGET_USER_ID,
          targetConversationId: CONV_ID,
          targetMessageId: MSG_ID,
          category: ReportCategory.HARASSMENT,
          details: secretDetails,
          status: ReportStatus.OPEN,
          resolutionNote: null,
          reviewedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          reporter: { id: REPORTER_ID, username: "alice" },
          targetUser: {
            id: TARGET_USER_ID,
            username: "bob",
            accountStatus: AccountStatus.ACTIVE,
            role: UserRole.USER,
          },
          targetMessage: {
            id: MSG_ID,
            conversationId: CONV_ID,
            content: secretMessageText,
            createdAt: new Date(),
            sender: { id: TARGET_USER_ID, username: "bob" },
          },
          reviewedBy: null,
        }),
      },
      conversationMember: {
        findFirst: vi.fn().mockResolvedValue({ conversationId: CONV_ID }),
      },
      message: {
        findMany: messageFindMany,
      },
      adminAuditLog: {
        create: auditCreate,
      },
    } as unknown as PrismaClient;

    const regularAuth = makeAuthService(UserRole.USER);
    const regularApp = express();
    regularApp.use(express.json());
    regularApp.use("/api/reports", reportsRouter(new ReportsService(db), regularAuth));
    expect((await request(regularApp).get(`/api/reports/${REPORT_ID}`).set("Cookie", cookie)).status).toBe(403);

    const modAuth = makeAuthService(UserRole.MODERATOR, "c9999999999999999999999999");
    const modApp = express();
    modApp.use(express.json());
    modApp.use("/api/reports", reportsRouter(new ReportsService(db), modAuth));

    const queueRes = await request(modApp).get("/api/reports").set("Cookie", cookie);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.reports[0]).not.toHaveProperty("targetMessage");
    expect(queueRes.body.reports[0]).not.toHaveProperty("targetConversation");
    expect(queueRes.body.reports[0]).not.toHaveProperty("details");
    expect(queueRes.body.reports[0].hasTargetMessage).toBe(true);
    expect(queueRes.body.reports[0].hasDetails).toBe(true);
    expect(auditCreate).not.toHaveBeenCalled();

    const detailRes = await request(modApp).get(`/api/reports/${REPORT_ID}`).set("Cookie", cookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.report.targetMessage).toEqual(expect.objectContaining({
      id: MSG_ID,
      content: secretMessageText,
      sender: { id: TARGET_USER_ID, username: "bob" },
    }));
    expect(detailRes.body.report.targetMessage).not.toHaveProperty("conversationId");
    expect(detailRes.body.report).not.toHaveProperty("targetConversation");
    expect(detailRes.body.report).not.toHaveProperty("targetConversationId");
    expect(detailRes.body.report).not.toHaveProperty("messages");
    expect(messageFindMany).not.toHaveBeenCalled();

    expect(auditCreate).toHaveBeenCalledTimes(1);
    const auditPayload = auditCreate.mock.calls[0]?.[0]?.data;
    expect(auditPayload).toMatchObject({
      action: "REPORT_CONTENT_VIEWED",
      targetType: "REPORT",
      targetId: REPORT_ID,
    });
    expect(JSON.stringify(auditPayload)).not.toContain(secretMessageText);
    expect(JSON.stringify(auditPayload)).not.toContain(secretDetails);
  });

  test("restricts updating reports to moderators and admins and records an audit log without message text", async () => {
    const auditCreate = vi.fn().mockResolvedValue({ id: "audit-r1" });
    const reportUpdate = vi.fn().mockResolvedValue({
      id: REPORT_ID,
      targetType: ReportTargetType.USER,
      category: ReportCategory.SPAM,
      status: ReportStatus.RESOLVED,
      resolutionNote: "Warned account",
      reviewedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      reporter: { id: REPORTER_ID, username: "alice" },
      targetUser: {
        id: TARGET_USER_ID,
        username: "bob",
        accountStatus: AccountStatus.ACTIVE,
        role: UserRole.USER,
      },
      reviewedBy: { id: REPORTER_ID, username: "mod_jane" },
    });
    const tx = {
      report: { update: reportUpdate },
      adminAuditLog: { create: auditCreate },
    };
    const db = {
      report: {
        findUnique: vi.fn().mockResolvedValue({
          id: REPORT_ID,
          status: ReportStatus.OPEN,
          category: ReportCategory.SPAM,
          targetType: ReportTargetType.USER,
        }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      $transaction: vi.fn(async (op: (client: typeof tx) => Promise<unknown>) => op(tx)),
    } as unknown as PrismaClient;

    const regularAuth = makeAuthService(UserRole.USER);
    const regularApp = express();
    regularApp.use(express.json());
    regularApp.use("/api/reports", reportsRouter(new ReportsService(db), regularAuth));

    expect((await request(regularApp).get("/api/reports").set("Cookie", cookie)).status).toBe(403);
    expect((await request(regularApp).patch(`/api/reports/${REPORT_ID}`).set("Cookie", cookie).set("Origin", env.APP_ORIGIN).send({ status: "RESOLVED" })).status).toBe(403);

    const modAuth = makeAuthService(UserRole.MODERATOR);
    const modApp = express();
    modApp.use(express.json());
    modApp.use("/api/reports", reportsRouter(new ReportsService(db), modAuth));

    const listRes = await request(modApp).get("/api/reports").set("Cookie", cookie);
    expect(listRes.status).toBe(200);

    const patchRes = await request(modApp)
      .patch(`/api/reports/${REPORT_ID}`)
      .set("Cookie", cookie)
      .set("Origin", env.APP_ORIGIN)
      .send({ status: "RESOLVED", resolutionNote: "Warned account" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.report).not.toHaveProperty("targetMessage");
    expect(patchRes.body.report).not.toHaveProperty("targetConversation");
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "REPORT_UPDATED",
        targetType: "REPORT",
        targetId: REPORT_ID,
      }),
    }));
  });
});
