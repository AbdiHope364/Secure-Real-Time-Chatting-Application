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
};

export type ChatMessage = {
  id: string;
  sender: string;
  content: string;
  sentAt: string;
  own: boolean;
  status?: "sent" | "delivered" | "read";
};

const conversations: Conversation[] = [
  { id: "maya", name: "Maya Chen", preview: "The new session is ready.", unread: 2, online: true, group: false },
  { id: "security-team", name: "Security team", preview: "Amina: I added the review notes.", unread: 0, online: false, group: true },
  { id: "leo", name: "Leo Martin", preview: "See you tomorrow.", unread: 0, online: true, group: false },
];

const messages: Record<string, ChatMessage[]> = {
  maya: [
    { id: "m1", sender: "Maya Chen", content: "Hi! Are you reviewing the privacy flow today?", sentAt: "2026-12-28T09:12:00.000Z", own: false },
    { id: "m2", sender: "You", content: "Yes. I am checking the account and session screens now.", sentAt: "2026-12-28T09:14:00.000Z", own: true, status: "read" },
    { id: "m3", sender: "Maya Chen", content: "The new session is ready.", sentAt: "2026-12-28T09:16:00.000Z", own: false },
  ],
  "security-team": [
    { id: "g1", sender: "Amina", content: "I added the review notes.", sentAt: "2026-12-28T08:40:00.000Z", own: false },
  ],
  leo: [
    { id: "l1", sender: "Leo Martin", content: "See you tomorrow.", sentAt: "2026-12-27T18:20:00.000Z", own: false },
  ],
};

export async function getConversations(): Promise<Conversation[]> {
  await Promise.resolve();
  return conversations;
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  await Promise.resolve();
  return messages[conversationId] ?? [];
}
