export type UserRole = "USER" | "MODERATOR" | "ADMIN";
export type MemberRole = "OWNER" | "MEMBER";

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  createdAt?: string;
}

export interface AuthUser extends PublicUser {
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends AuthTokens {
  user: AuthUser;
}

export interface ConversationMember {
  userId: string;
  role: MemberRole;
  lastReadAt: string | null;
  joinedAt: string;
  user: PublicUser;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  sender?: PublicUser;
}

export interface Conversation {
  id: string;
  isGroup: boolean;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  members: ConversationMember[];
  messages: Message[];
  unreadCount?: number;
}

export interface BlockEntry {
  id: string;
  blockedId: string;
  createdAt: string;
  blocked: PublicUser;
}

export interface SessionEntry {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface PrivacyConsent {
  id: string;
  policyVersion: string;
  acceptedAt: string;
  revokedAt: string | null;
}

export type ReportStatus = "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";

export interface ReportEntry {
  id: string;
  reporterId: string;
  reportedUserId: string | null;
  messageId: string | null;
  reason: string;
  details: string | null;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  reporter: PublicUser;
  reportedUser: PublicUser | null;
  message: {
    id: string;
    conversationId: string;
    content: string;
    deletedAt: string | null;
    createdAt: string;
  } | null;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  createdAt: string;
  actor: PublicUser | null;
}
