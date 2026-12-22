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
}

export interface BlockEntry {
  id: string;
  blockedId: string;
  createdAt: string;
  blocked: PublicUser;
}
