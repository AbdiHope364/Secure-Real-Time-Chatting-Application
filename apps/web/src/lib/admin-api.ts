import { apiFetch } from "./api";
import type { UserRole } from "../components/auth-session-provider";

export type AccountStatus = "ACTIVE" | "SUSPENDED" | "PENDING_DELETION" | "FINALIZING";
export type ReportTargetType = "USER" | "CONVERSATION" | "MESSAGE";
export type ReportStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED";
export type ReportCategory =
  | "HARASSMENT"
  | "SPAM"
  | "INAPPROPRIATE_CONTENT"
  | "IMPERSONATION"
  | "OTHER";

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type PlatformStatus = {
  registrationEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
};

export type PlatformSettings = PlatformStatus & {
  id: string;
  maxGroupMembers: number;
  updatedById: string | null;
  updatedAt: string;
};

export type AdminAuditLog = {
  id: string;
  actorId: string | null;
  actorUsername: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type AdminOverview = {
  users: {
    total: number;
    active: number;
    suspended: number;
    pendingDeletion: number;
    finalizing: number;
    admins: number;
    moderators: number;
    newLast24h: number;
    newLast7d: number;
  };
  sessions: {
    active: number;
    stale: number;
    adminActive: number;
  };
  security: {
    activeResetTokens: number;
    dueAccountDeletions: number;
    expiredReservations: number;
  };
  reports: {
    open: number;
    underReview: number;
    resolved: number;
    dismissed: number;
    openByCategory: Array<{ category: ReportCategory; count: number }>;
  };
  attention: {
    suspendedUsers: Array<{
      id: string;
      username: string;
      role: UserRole;
      suspendedAt: string | null;
      suspendedReason: string | null;
    }>;
    pendingDeletionUsers: Array<{
      id: string;
      username: string;
      role: UserRole;
      deletionRequestedAt: string | null;
      deletionDueAt: string | null;
    }>;
  };
  usernameReservations: number;
  platformSettings: PlatformSettings;
  recentAuditLogs: AdminAuditLog[];
  runtime: {
    nodeVersion: string;
    uptimeSeconds: number;
    environment: string;
    memoryRssMb: number;
    databaseStatus: "connected" | "disconnected";
    databaseLatencyMs: number | null;
  };
};

export type AdminUserRow = {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  suspendedAt: string | null;
  suspendedReason: string | null;
  deletionRequestedAt: string | null;
  deletionDueAt: string | null;
  createdAt: string;
  updatedAt: string;
  hasAvatar: boolean;
  counts: {
    activeSessions: number;
    reportsAgainst: number;
  };
};

export type AdminUserDetails = {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  suspendedAt: string | null;
  suspendedReason: string | null;
  deletionRequestedAt: string | null;
  deletionDueAt: string | null;
  createdAt: string;
  updatedAt: string;
  bio: string;
  hasAvatar: boolean;
  privacy: {
    profileVisibility: string;
    readReceipts: boolean;
    onlineVisibility: string;
    lastSeen: string;
    messageRequests: string;
    searchableByName: boolean;
  } | null;
  sessions: Array<{
    id: string;
    userAgent: string | null;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: string;
  }>;
  reportsAgainst: Array<{
    id: string;
    category: ReportCategory;
    status: ReportStatus;
    targetType: ReportTargetType;
    createdAt: string;
  }>;
  auditLogs: AdminAuditLog[];
};

export type AdminSessionRow = {
  id: string;
  userId: string;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  user: {
    id: string;
    username: string;
    email: string;
    role: UserRole;
    accountStatus: AccountStatus;
  };
};

export type AdminUsernameReservation = {
  usernameNormalized: string;
  expiresAt: string;
  createdAt: string;
};

export type ReportQueueItem = {
  id: string;
  targetType: ReportTargetType;
  category: ReportCategory;
  status: ReportStatus;
  resolutionNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  hasDetails: boolean;
  hasTargetMessage: boolean;
  reporter: { id: string; username: string } | null;
  targetUser: { id: string; username: string; accountStatus: AccountStatus; role: UserRole } | null;
  reviewedBy: { id: string; username: string } | null;
};

export type ReportDetail = {
  id: string;
  targetType: ReportTargetType;
  category: ReportCategory;
  details: string | null;
  status: ReportStatus;
  resolutionNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reporter: { id: string; username: string } | null;
  targetUser: { id: string; username: string; accountStatus: AccountStatus; role: UserRole } | null;
  targetMessage: {
    id: string;
    content: string;
    createdAt: string;
    sender: { id: string; username: string } | null;
  } | null;
  reviewedBy: { id: string; username: string } | null;
};

async function readJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  if (!response.ok) {
    let message = fallbackMessage;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

async function ensureOk(response: Response, fallbackMessage: string): Promise<void> {
  if (!response.ok) {
    let message = fallbackMessage;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new Error(message);
  }
}

function buildQuery(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export async function getPlatformStatus(): Promise<PlatformStatus> {
  const response = await apiFetch("/api/platform/status");
  return readJsonOrThrow<PlatformStatus>(response, "Could not load platform status");
}

export async function submitReport(input: {
  targetType: ReportTargetType;
  targetUserId?: string;
  targetConversationId?: string;
  targetMessageId?: string;
  category: ReportCategory;
  details?: string;
}) {
  const response = await apiFetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readJsonOrThrow<{ report: { id: string } }>(response, "Could not submit report");
}

export async function getReports(params: {
  status?: ReportStatus;
  category?: ReportCategory;
  q?: string;
  page?: number;
  limit?: number;
} = {}) {
  const response = await apiFetch(`/api/reports${buildQuery(params)}`);
  return readJsonOrThrow<{ reports: ReportQueueItem[]; pagination: PaginationMeta }>(
    response,
    "Could not load reports",
  );
}

export async function getReportDetails(reportId: string) {
  const response = await apiFetch(`/api/reports/${encodeURIComponent(reportId)}`);
  return readJsonOrThrow<{ report: ReportDetail }>(response, "Could not load report details");
}

export async function updateReport(
  reportId: string,
  input: { status: ReportStatus; resolutionNote?: string },
) {
  const response = await apiFetch(`/api/reports/${encodeURIComponent(reportId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readJsonOrThrow<{ report: ReportQueueItem }>(response, "Could not update report");
}

export async function getAdminOverview() {
  const response = await apiFetch("/api/admin/overview");
  return readJsonOrThrow<AdminOverview>(response, "Could not load admin overview");
}

export async function getAdminUsers(params: {
  q?: string;
  role?: UserRole;
  status?: AccountStatus;
  page?: number;
  limit?: number;
} = {}) {
  const response = await apiFetch(`/api/admin/users${buildQuery(params)}`);
  return readJsonOrThrow<{ users: AdminUserRow[]; pagination: PaginationMeta }>(
    response,
    "Could not load users",
  );
}

export async function getAdminUserDetails(userId: string) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`);
  return readJsonOrThrow<{ user: AdminUserDetails }>(response, "Could not load user details");
}

export async function updateAdminUserRole(userId: string, role: UserRole) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  return readJsonOrThrow<{ user: { id: string; role: UserRole } }>(
    response,
    "Could not update user role",
  );
}

export async function suspendAdminUser(userId: string, reason: string) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/suspend`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  return readJsonOrThrow<{ user: { id: string; accountStatus: AccountStatus } }>(
    response,
    "Could not suspend user",
  );
}

export async function unsuspendAdminUser(userId: string) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/unsuspend`, {
    method: "POST",
  });
  return readJsonOrThrow<{ user: { id: string; accountStatus: AccountStatus } }>(
    response,
    "Could not unsuspend user",
  );
}

export async function cancelAdminUserDeletion(userId: string) {
  const response = await apiFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/cancel-deletion`,
    { method: "POST" },
  );
  return readJsonOrThrow<{ user: { id: string; accountStatus: AccountStatus } }>(
    response,
    "Could not cancel pending deletion",
  );
}

export async function revokeAdminUserSessions(userId: string) {
  const response = await apiFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/sessions/revoke-all`,
    { method: "POST" },
  );
  return readJsonOrThrow<{ revokedCount: number }>(response, "Could not revoke user sessions");
}

export async function revokeAdminUserSession(userId: string, sessionId: string) {
  const response = await apiFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
  );
  await ensureOk(response, "Could not revoke session");
}

export async function deleteAdminUserAvatar(userId: string) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/avatar`, {
    method: "DELETE",
  });
  await ensureOk(response, "Could not remove user avatar");
}

export async function deleteAdminUser(userId: string) {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
  await ensureOk(response, "Could not delete user");
}

export async function getAdminSessions(params: { q?: string; page?: number; limit?: number } = {}) {
  const response = await apiFetch(`/api/admin/sessions${buildQuery(params)}`);
  return readJsonOrThrow<{ sessions: AdminSessionRow[]; pagination: PaginationMeta }>(
    response,
    "Could not load active sessions",
  );
}

export async function revokeAdminSession(sessionId: string) {
  const response = await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
  await ensureOk(response, "Could not revoke session");
}

export async function purgeExpiredSessions() {
  const response = await apiFetch("/api/admin/maintenance/purge-expired-sessions", {
    method: "POST",
  });
  return readJsonOrThrow<{ deletedCount: number }>(
    response,
    "Could not purge expired sessions",
  );
}

export async function revokeAllNonAdminSessions() {
  const response = await apiFetch("/api/admin/maintenance/revoke-non-admin-sessions", {
    method: "POST",
  });
  return readJsonOrThrow<{ revokedCount: number; affectedUsers: number }>(
    response,
    "Could not revoke non-admin sessions",
  );
}

export async function purgeExpiredUsernameReservations() {
  const response = await apiFetch("/api/admin/maintenance/purge-expired-reservations", {
    method: "POST",
  });
  return readJsonOrThrow<{ deletedCount: number }>(
    response,
    "Could not purge expired username reservations",
  );
}

export async function getAdminUsernameReservations(
  params: { q?: string; page?: number; limit?: number } = {},
) {
  const response = await apiFetch(`/api/admin/username-reservations${buildQuery(params)}`);
  return readJsonOrThrow<{
    reservations: AdminUsernameReservation[];
    pagination: PaginationMeta;
  }>(response, "Could not load username reservations");
}

export async function releaseAdminUsernameReservation(usernameNormalized: string) {
  const response = await apiFetch(
    `/api/admin/username-reservations/${encodeURIComponent(usernameNormalized)}`,
    { method: "DELETE" },
  );
  await ensureOk(response, "Could not release username reservation");
}

export async function runAdminDeletionFinalizer() {
  const response = await apiFetch("/api/admin/maintenance/finalize-account-deletions", {
    method: "POST",
  });
  return readJsonOrThrow<{ claimed: number; finalized: number; failed: number }>(
    response,
    "Could not run deletion finalizer",
  );
}

export async function getAdminSettings() {
  const response = await apiFetch("/api/admin/settings");
  return readJsonOrThrow<{ settings: PlatformSettings }>(
    response,
    "Could not load platform settings",
  );
}

export async function updateAdminSettings(input: {
  registrationEnabled?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string | null;
  maxGroupMembers?: number;
}) {
  const response = await apiFetch("/api/admin/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readJsonOrThrow<{ settings: PlatformSettings }>(
    response,
    "Could not update platform settings",
  );
}

export async function getAdminAuditLogs(params: {
  action?: string;
  targetType?: string;
  q?: string;
  page?: number;
  limit?: number;
} = {}) {
  const response = await apiFetch(`/api/admin/audit-logs${buildQuery(params)}`);
  return readJsonOrThrow<{ logs: AdminAuditLog[]; pagination: PaginationMeta }>(
    response,
    "Could not load audit logs",
  );
}
