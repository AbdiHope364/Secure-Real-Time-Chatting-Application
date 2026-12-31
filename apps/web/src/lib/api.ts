export function apiFetch(path: string, init: RequestInit = {}) {
  return fetch(path, { ...init, credentials: 'include' });
}

export type Conversation = {
  id: string;
  name: string;
  username: string;
  userId: string;
  preview: string;
  lastMessageAt: string;
  unread: number;
};

export type ChatMessage = {
  id: string;
  sender: string;
  content: string;
  sentAt: string;
  own: boolean;
  status?: 'sent' | 'delivered' | 'read';
};

export type Profile = { id: string; username: string; fullName?: string; bio?: string };

export async function getConversations(): Promise<Conversation[]> {
  const response = await apiFetch('/api/conversations');
  if (!response.ok) throw new Error('Could not load conversations');
  return response.json() as Promise<Conversation[]>;
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const response = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages`);
  if (!response.ok) throw new Error('Could not load messages');
  return response.json() as Promise<ChatMessage[]>;
}

export async function sendMessage(conversationId: string, content: string): Promise<ChatMessage> {
  const response = await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!response.ok) throw new Error('Could not send message');
  return response.json() as Promise<ChatMessage>;
}

export async function startConversation(userId: string): Promise<{ id: string }> {
  const response = await apiFetch('/api/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (!response.ok) throw new Error('Could not start conversation');
  return response.json() as Promise<{ id: string }>;
}
