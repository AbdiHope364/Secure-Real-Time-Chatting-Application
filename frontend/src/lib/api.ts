import { clearStoredTokens, getStoredTokens, setStoredTokens } from "./auth-storage";
import type {
  AuditLogEntry,
  AuthResponse,
  AuthTokens,
  AuthUser,
  BlockEntry,
  Conversation,
  Message,
  PrivacyConsent,
  PublicUser,
  ReportEntry,
  ReportStatus,
  SessionEntry,
} from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let refreshPromise: Promise<AuthTokens | null> | null = null;

async function refreshSession(): Promise<AuthTokens | null> {
  const tokens = getStoredTokens();
  if (!tokens) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_URL}/api/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
        if (!res.ok) {
          clearStoredTokens();
          return null;
        }
        const nextTokens = (await res.json()) as AuthTokens;
        setStoredTokens(nextTokens);
        return nextTokens;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }

  return refreshPromise;
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
  retry?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, retry = true, headers, ...rest } = options;
  const finalHeaders = new Headers(headers);

  if (rest.body && !finalHeaders.has("Content-Type")) {
    finalHeaders.set("Content-Type", "application/json");
  }

  if (auth) {
    const tokens = getStoredTokens();
    if (tokens?.accessToken) {
      finalHeaders.set("Authorization", `Bearer ${tokens.accessToken}`);
    }
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  if (res.status === 401 && auth && retry) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, retry: false });
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }

  return data as T;
}

export const api = {
  register: (payload: { email: string; username: string; displayName: string; password: string }) =>
    apiRequest<AuthResponse>("/api/auth/register", {
      method: "POST",
      auth: false,
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    apiRequest<AuthResponse>("/api/auth/login", {
      method: "POST",
      auth: false,
      body: JSON.stringify(payload),
    }),
  logout: (refreshToken: string) =>
    apiRequest<void>("/api/auth/logout", {
      method: "POST",
      auth: false,
      body: JSON.stringify({ refreshToken }),
    }),
  me: () => apiRequest<{ user: AuthUser }>("/api/auth/me"),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: boolean }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  updateMe: (displayName: string) =>
    apiRequest<{ user: AuthUser }>("/api/users/me", {
      method: "PATCH",
      body: JSON.stringify({ displayName }),
    }),
  searchUsers: (q: string) =>
    apiRequest<{ users: PublicUser[] }>(`/api/users?q=${encodeURIComponent(q)}&limit=20`),
  listBlocks: () => apiRequest<{ blocks: BlockEntry[] }>("/api/blocks"),
  blockUser: (userId: string) =>
    apiRequest<{ block: { id: string } }>(`/api/blocks/${encodeURIComponent(userId)}`, {
      method: "POST",
    }),
  unblockUser: (userId: string) =>
    apiRequest<void>(`/api/blocks/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    }),
  listConversations: () => apiRequest<{ conversations: Conversation[] }>("/api/conversations"),
  createConversation: (payload: { isGroup?: boolean; title?: string; memberIds: string[] }) =>
    apiRequest<{ conversation: Conversation }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  markConversationRead: (conversationId: string) =>
    apiRequest<{ ok: boolean }>(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
      method: "POST",
    }),
  listMessages: (conversationId: string, cursor?: string) => {
    const query = cursor ? `?limit=50&cursor=${encodeURIComponent(cursor)}` : "?limit=50";
    return apiRequest<{ messages: Message[]; nextCursor: string | null }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages${query}`,
    );
  },
  sendMessage: (conversationId: string, content: string) =>
    apiRequest<{ message: Message }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ content }),
      },
    ),
  editMessage: (messageId: string, content: string) =>
    apiRequest<{ message: Message }>(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    }),
  deleteMessage: (messageId: string) =>
    apiRequest<void>(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: "DELETE",
    }),
  listSessions: () => apiRequest<{ sessions: SessionEntry[] }>("/api/sessions"),
  revokeSession: (sessionId: string) =>
    apiRequest<void>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
  revokeAllSessions: () => apiRequest<void>("/api/sessions", { method: "DELETE" }),
  listConsents: () => apiRequest<{ consents: PrivacyConsent[] }>("/api/privacy/consents"),
  acceptConsent: (policyVersion: string) =>
    apiRequest<{ consent: PrivacyConsent }>("/api/privacy/consents", {
      method: "POST",
      body: JSON.stringify({ policyVersion }),
    }),
  revokeConsent: (policyVersion: string) =>
    apiRequest<void>(`/api/privacy/consents/${encodeURIComponent(policyVersion)}`, {
      method: "DELETE",
    }),
  exportMyData: () => apiRequest<Record<string, unknown>>("/api/privacy/export"),
  deleteAccount: () => apiRequest<void>("/api/privacy/account", { method: "DELETE" }),
  createReport: (payload: {
    reportedUserId?: string;
    messageId?: string;
    reason: string;
    details?: string;
  }) =>
    apiRequest<{ report: ReportEntry }>("/api/reports", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listMyReports: () => apiRequest<{ reports: ReportEntry[] }>("/api/reports/mine"),
  listReports: (status?: ReportStatus) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiRequest<{ reports: ReportEntry[] }>(`/api/reports${query}`);
  },
  updateReportStatus: (reportId: string, status: ReportStatus) =>
    apiRequest<{ report: ReportEntry }>(`/api/reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  listAuditLogs: (limit = 50) =>
    apiRequest<{ logs: AuditLogEntry[] }>(`/api/audit?limit=${limit}`),
};
