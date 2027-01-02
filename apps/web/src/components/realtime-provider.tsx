'use client';

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@securechat/shared';
import { useAuthSession } from './auth-session-provider';

type RealtimeMessage = {
  id: string;
  conversationId: string;
  senderId: string | null;
  sender: string;
  content: string;
  sentAt: string;
  own: boolean;
  status?: 'sent';
};

export type SocketAckResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; code: string; error: string };
type SocketAck<T = unknown> = (response: SocketAckResponse<T>) => void;

type ServerEvents = {
  'message:new': (message: RealtimeMessage) => void;
  'message:delivered': (receipt: { messageId: string; conversationId: string; deliveredAt: string }) => void;
  'message:read': (receipt: { messageId: string; conversationId: string; readAt: string }) => void;
  'typing:start': (input: { conversationId: string; userId: string }) => void;
  'typing:stop': (input: { conversationId: string; userId: string }) => void;
  'presence:update': (input: { userId: string; online?: boolean; lastSeenAt?: string }) => void;
  'conversation:updated': (input: { conversationId: string; removed: boolean }) => void;
  'socket:error': (input: { event: string; code: string; error: string }) => void;
};

type ClientEvents = {
  'conversation:join': (input: { conversationId: string }, ack?: SocketAck<{ conversationId: string }>) => void;
  'conversation:leave': (input: { conversationId: string }, ack?: SocketAck<{ conversationId: string }>) => void;
  'message:send': (
    input: { conversationId: string; clientMessageId: string; content: string },
    ack?: SocketAck<{ message: RealtimeMessage; duplicate: boolean }>,
  ) => void;
  'message:delivered': (input: { messageId: string }, ack?: SocketAck<{ messageId: string }>) => void;
  'message:read': (input: { messageId: string }, ack?: SocketAck<{ messageId: string; read: boolean }>) => void;
  'typing:start': (input: { conversationId: string }, ack?: SocketAck<{ conversationId: string }>) => void;
  'typing:stop': (input: { conversationId: string }, ack?: SocketAck<{ conversationId: string }>) => void;
};

export type RealtimeSocket = Socket<ServerEvents, ClientEvents>;

type RealtimeContextValue = {
  socket: RealtimeSocket | null;
  connected: boolean;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuthSession();
  const [socket, setSocket] = useState<RealtimeSocket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!session || session.role === 'ADMIN') {
      setSocket(null);
      setConnected(false);
      return;
    }

    const client = io({
      path: '/socket.io',
      addTrailingSlash: false,
      transports: ['polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    }) as RealtimeSocket;

    setSocket(client);
    client.on('connect', () => setConnected(true));
    client.on('disconnect', () => setConnected(false));
    client.on('connect_error', () => setConnected(false));

    return () => {
      client.disconnect();
      setConnected(false);
      setSocket(null);
    };
  }, [session?.role, session?.sessionId]);

  const value = useMemo(() => ({ socket, connected }), [connected, socket]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  const context = useContext(RealtimeContext);
  if (!context) throw new Error('useRealtime must be used within RealtimeProvider');
  return context;
}

export { SOCKET_EVENTS };
