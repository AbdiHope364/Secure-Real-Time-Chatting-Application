export function apiFetch(path: string, init: RequestInit = {}) {
  return fetch(path, {
    ...init,
    credentials: "include",
  });
}

export type Conversation = {
  id: string;
  name: string;
  preview: string;
  unread: number;
  online: boolean;
  group: boolean;
  memberCount: number;
  otherUserId: string | null;
};

export type ChatMessage = {
  id: string;
  sender: string;
  content: string;
  sentAt: string;
  own: boolean;
  status?: "sent" | "delivered" | "read";
};

type ConversationSummary = {
  id: string;
  type: "DIRECT" | "GROUP";
  name: string;
  otherUserId: string | null;
  memberCount: number;
  updatedAt: string;
  lastMessage: { content: string; sentAt: string; sender: string } | null;
};

export type ConversationDetails = {
  id: string;
  type: "DIRECT" | "GROUP";
  name: string | null;
  members: Array<{
    userId: string;
    role: "ADMIN" | "MEMBER";
    user: { id: string; username: string };
  }>;
};

export type FoundUser = { id: string; username: string; fullName?: string };

export async function searchUsers(query: string): Promise<FoundUser[]> {
  const response = await apiFetch(`/api/users/search?q=${encodeURIComponent(query)}`);
  if (!response.ok) throw new Error("Could not search users");
  return response.json() as Promise<FoundUser[]>;
}

export async function getConversations(): Promise<Conversation[]> {
  const response = await apiFetch("/api/conversations");
  if (!response.ok) throw new Error("Could not load conversations");
  const payload = (await response.json()) as { conversations: ConversationSummary[] };
  return payload.conversations.map((conversation) => ({
    id: conversation.id,
    name: conversation.name,
    preview: conversation.lastMessage?.content ?? "Start a conversation",
    unread: 0,
    online: false,
    group: conversation.type === "GROUP",
    memberCount: conversation.memberCount,
    otherUserId: conversation.otherUserId,
  }));
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const response = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages`);
  if (!response.ok) throw new Error("Could not load messages");
  const payload = (await response.json()) as { messages: ChatMessage[] };
  return payload.messages;
}

export async function getConversationDetails(conversationId: string) {
  const response = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}`);
  if (!response.ok) throw new Error("Could not load conversation");
  const payload = (await response.json()) as { conversation: ConversationDetails };
  return payload.conversation;
}

export async function createDirectConversation(userId: string) {
  const response = await apiFetch("/api/conversations/direct", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
  if (!response.ok) throw new Error("Could not start conversation");
  const payload = (await response.json()) as { conversation: { id: string } };
  return payload.conversation.id;
}

export async function createGroup(name: string, memberIds: string[]) {
  const response = await apiFetch("/api/conversations/groups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, memberIds }),
  });
  if (!response.ok) throw new Error("Could not create group");
  const payload = (await response.json()) as { conversation: { id: string } };
  return payload.conversation.id;
}

export async function addGroupMember(conversationId: string, userId: string) {
  const response = await apiFetch(
    `/api/conversations/groups/${encodeURIComponent(conversationId)}/members`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }) },
  );
  if (!response.ok) throw new Error("Could not add group member");
}

export async function removeGroupMember(conversationId: string, userId: string) {
  const response = await apiFetch(
    `/api/conversations/groups/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) throw new Error("Could not remove group member");
}

export async function setGroupMemberRole(
  conversationId: string,
  userId: string,
  role: "ADMIN" | "MEMBER",
) {
  const response = await apiFetch(
    `/api/conversations/groups/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}/role`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
  if (!response.ok) throw new Error("Could not update group member role");
}

export async function leaveGroup(conversationId: string) {
  const response = await apiFetch(
    `/api/conversations/groups/${encodeURIComponent(conversationId)}/membership`,
    { method: "DELETE" },
  );
  if (!response.ok) throw new Error("Could not leave group");
}
