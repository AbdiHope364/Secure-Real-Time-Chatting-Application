'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCheck,
  Flag,
  Info,
  LoaderCircle,
  MoreHorizontal,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuthSession } from '../../../../components/auth-session-provider';
import { SOCKET_EVENTS, useRealtime } from '../../../../components/realtime-provider';
import {
  getConversationDetails,
  getMessages,
  type ChatMessage,
  type ConversationDetails,
} from '../../../../lib/api';
import { submitReport, type ReportCategory } from '../../../../lib/admin-api';

function MessageSkeleton() {
  return (
    <div className="message-list" aria-label="Loading messages">
      <p className="state-message" role="status">Loading your conversation…</p>
      <div className="message" aria-hidden="true"><div className="skeleton-line" /><div className="skeleton-line short" /></div>
      <div className="message own" aria-hidden="true"><div className="skeleton-line" /><div className="skeleton-line short" /></div>
    </div>
  );
}

type PendingMessage = { clientMessageId: string; content: string };

export default function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const router = useRouter();
  const { session } = useAuthSession();
  const { socket, connected } = useRealtime();
  const conversationId = params.conversationId;
  const [details, setDetails] = useState<ConversationDetails | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [reportTarget, setReportTarget] = useState<
    { type: 'CONVERSATION' } | { type: 'MESSAGE'; messageId: string } | null
  >(null);
  const [toast, setToast] = useState('');
  const [reportReason, setReportReason] = useState<ReportCategory | ''>('');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [presence, setPresence] = useState<boolean | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<number | undefined>(undefined);
  const pendingMessages = useRef<PendingMessage[]>([]);

  const submitPendingMessage = useCallback((pending: PendingMessage) => {
    if (!socket?.connected) return;
    socket.emit(SOCKET_EVENTS.MESSAGE_SEND, {
      conversationId,
      clientMessageId: pending.clientMessageId,
      content: pending.content,
    }, (response) => {
      if (response.ok === false) {
        setError(response.error);
        return;
      }
      pendingMessages.current = pendingMessages.current.filter(
        (item) => item.clientMessageId !== pending.clientMessageId,
      );
      setMessages((current) => current.some((message) => message.id === response.data.message.id)
        ? current
        : [...current, response.data.message]);
      setDraft((current) => current.trim() === pending.content ? '' : current);
    });
  }, [conversationId, socket]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([getMessages(conversationId), getConversationDetails(conversationId)])
      .then(([items, conversation]) => {
        if (active) {
          setMessages(items);
          setDetails(conversation);
          setPresence(null);
          setTypingUsers([]);
        }
      })
      .catch(() => {
        if (active) setError('We couldn’t load this conversation or you no longer have access.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [conversationId, reloadKey]);

  useEffect(() => {
    if (!socket) return;
    let active = true;

    const acknowledgeVisibleMessages = (items: ChatMessage[]) => {
      for (const message of items) {
        if (!message.own) {
          socket.emit(SOCKET_EVENTS.MESSAGE_DELIVERED, { messageId: message.id });
          socket.emit(SOCKET_EVENTS.MESSAGE_READ, { messageId: message.id });
        }
      }
    };
    const synchronize = () => {
      socket.emit(SOCKET_EVENTS.CONVERSATION_JOIN, { conversationId }, (response) => {
        if (active && response.ok === false) setError(response.error);
      });
      for (const pending of pendingMessages.current) submitPendingMessage(pending);
      void getMessages(conversationId).then((items) => {
        if (!active) return;
        setMessages(items);
        acknowledgeVisibleMessages(items);
        setError('');
      }).catch(() => {
        if (active) setError('Could not refresh messages after reconnecting.');
      });
    };
    const onNewMessage = (message: ChatMessage & { conversationId: string }) => {
      if (message.conversationId !== conversationId) return;
      setMessages((current) => current.some((item) => item.id === message.id)
        ? current
        : [...current, message]);
      if (!message.own) {
        socket.emit(SOCKET_EVENTS.MESSAGE_DELIVERED, { messageId: message.id });
        socket.emit(SOCKET_EVENTS.MESSAGE_READ, { messageId: message.id });
      }
    };
    const onDelivered = (receipt: { messageId: string; conversationId: string }) => {
      if (receipt.conversationId !== conversationId) return;
      setMessages((current) => current.map((message) =>
        message.id === receipt.messageId && message.own
          ? { ...message, status: message.status === 'read' ? 'read' : 'delivered' }
          : message,
      ));
    };
    const onRead = (receipt: { messageId: string; conversationId: string }) => {
      if (receipt.conversationId !== conversationId) return;
      setMessages((current) => current.map((message) =>
        message.id === receipt.messageId && message.own ? { ...message, status: 'read' } : message,
      ));
    };
    const onTypingStart = (event: { conversationId: string; userId: string }) => {
      if (event.conversationId === conversationId && event.userId !== session?.userId) {
        setTypingUsers((current) => current.includes(event.userId) ? current : [...current, event.userId]);
      }
    };
    const onTypingStop = (event: { conversationId: string; userId: string }) => {
      if (event.conversationId === conversationId) {
        setTypingUsers((current) => current.filter((userId) => userId !== event.userId));
      }
    };
    const onPresence = (event: { userId: string; online?: boolean }) => {
      const peer = details?.members.find((member) => member.userId === event.userId && member.userId !== session?.userId);
      if (peer && event.online !== undefined) setPresence(event.online);
    };
    const onConversationUpdated = (event: { conversationId: string; removed: boolean }) => {
      if (event.conversationId !== conversationId) return;
      if (event.removed) {
        router.replace('/chats');
        return;
      }
      setReloadKey((value) => value + 1);
    };
    const onSocketError = (event: { error: string }) => setError(event.error);

    socket.on('connect', synchronize);
    socket.on(SOCKET_EVENTS.MESSAGE_NEW, onNewMessage);
    socket.on(SOCKET_EVENTS.MESSAGE_DELIVERED, onDelivered);
    socket.on(SOCKET_EVENTS.MESSAGE_READ, onRead);
    socket.on(SOCKET_EVENTS.TYPING_START, onTypingStart);
    socket.on(SOCKET_EVENTS.TYPING_STOP, onTypingStop);
    socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, onPresence);
    socket.on(SOCKET_EVENTS.CONVERSATION_UPDATED, onConversationUpdated);
    socket.on(SOCKET_EVENTS.ERROR, onSocketError);
    if (socket.connected) synchronize();

    return () => {
      active = false;
      socket.off('connect', synchronize);
      socket.off(SOCKET_EVENTS.MESSAGE_NEW, onNewMessage);
      socket.off(SOCKET_EVENTS.MESSAGE_DELIVERED, onDelivered);
      socket.off(SOCKET_EVENTS.MESSAGE_READ, onRead);
      socket.off(SOCKET_EVENTS.TYPING_START, onTypingStart);
      socket.off(SOCKET_EVENTS.TYPING_STOP, onTypingStop);
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATE, onPresence);
      socket.off(SOCKET_EVENTS.CONVERSATION_UPDATED, onConversationUpdated);
      socket.off(SOCKET_EVENTS.ERROR, onSocketError);
      socket.emit(SOCKET_EVENTS.CONVERSATION_LEAVE, { conversationId });
    };
  }, [conversationId, details?.members, router, session?.userId, socket, submitPendingMessage]);

  useEffect(() => {
    if (!loading && !error) endRef.current?.scrollIntoView({ block: 'end' });
  }, [error, loading, messages]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function sendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || blocked || content.length > 2000) return;
    if (!socket || !connected) {
      setError('You’re offline. Your message has not been sent.');
      return;
    }
    setError('');
    const pending = pendingMessages.current.find((item) => item.content === content)
      ?? { clientMessageId: crypto.randomUUID(), content };
    if (!pendingMessages.current.some((item) => item.clientMessageId === pending.clientMessageId)) {
      pendingMessages.current.push(pending);
    }
    submitPendingMessage(pending);
    socket.emit(SOCKET_EVENTS.TYPING_STOP, { conversationId });
  }

  function updateDraft(value: string) {
    setDraft(value);
    if (!socket || !connected) return;
    socket.emit(SOCKET_EVENTS.TYPING_START, { conversationId });
    if (typingTimer.current !== undefined) window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => {
      socket.emit(SOCKET_EVENTS.TYPING_STOP, { conversationId });
    }, 2_000);
  }

  useEffect(() => {
    return () => {
      if (typingTimer.current !== undefined) {
        window.clearTimeout(typingTimer.current);
      }
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  async function submitConversationReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportReason || !reportTarget || submittingReport) return;
    setSubmittingReport(true);
    try {
      await submitReport(
        reportTarget.type === 'MESSAGE'
          ? {
              targetType: 'MESSAGE',
              targetConversationId: conversationId,
              targetMessageId: reportTarget.messageId,
              category: reportReason,
              details: reportDetails.trim() || undefined,
            }
          : {
              targetType: 'CONVERSATION',
              targetConversationId: conversationId,
              category: reportReason,
              details: reportDetails.trim() || undefined,
            },
      );
      setReportTarget(null);
      setReportReason('');
      setReportDetails('');
      setToast('Report submitted to the moderation team.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not submit report. Please try again.');
    } finally {
      setSubmittingReport(false);
    }
  }

  function getDayLabel(dateValue: string) {
    const date = new Date(dateValue);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  }

  const isGroup = details?.type === 'GROUP';
  const conversationName = isGroup ? details?.name ?? 'Group' : details?.members
    .find((member) => member.userId !== session?.userId)?.user.username ?? 'Conversation';
  const initials = conversationName.slice(0, 2).toUpperCase();
  const typingNames = typingUsers.map((userId) =>
    details?.members.find((member) => member.userId === userId)?.user.username ?? 'Someone',
  );

  return (
    <>
      <main className="chat-view" aria-label={`Conversation with ${conversationName}`}>
        <header className="chat-header">
          <div className="chat-header-person">
            <Link className="icon-button chat-back" href="/chats" aria-label="Back to conversations"><ArrowLeft /></Link>
            <span className={`avatar ${isGroup ? 'group-avatar' : ''}`} aria-hidden="true">{initials}</span>
            <div className="chat-header-copy">
              <h1>{conversationName}</h1>
              <p>{isGroup
                ? `Group conversation · ${details?.members.length ?? 0} members`
                : presence === null ? ' ' : <><span className="status-dot" aria-hidden="true" />{presence ? 'Online' : 'Offline'}</>}</p>
            </div>
          </div>
          <div className="chat-header-actions">
            <button className="icon-button" type="button" aria-label="Conversation details" title="Conversation details" onClick={() => setToast(isGroup ? 'Group details are available in Groups.' : 'Your privacy settings control who can see your activity.')}><Info /></button>
            {!isGroup && <button className="icon-button" type="button" aria-label={blocked ? 'Unblock this person' : 'Block this person'} title={blocked ? 'Unblock' : 'Block'} onClick={() => { setBlocked((current) => !current); setToast(blocked ? 'Unblocked in this preview; this change is not saved.' : 'Blocked in this preview; this change is not saved.'); }}><Shield /></button>}
            <button className="icon-button" type="button" aria-label="Report this conversation" title="Report conversation" onClick={() => setReportTarget({ type: 'CONVERSATION' })}><Flag /></button>
          </div>
        </header>

        {(!connected || error) && (
          <div className="reconnecting-banner" role="alert">
            <LoaderCircle aria-hidden="true" /> {connected ? error : 'Reconnecting…'}
            <button className="text-button" type="button" onClick={() => setReloadKey((value) => value + 1)}>Retry</button>
          </div>
        )}

        {loading ? <MessageSkeleton /> : (
          <section className="message-list" aria-live="polite" aria-label="Messages">
            <button className="load-older" type="button" onClick={() => setToast('You’re viewing the latest messages.')}>Load older messages</button>
            {messages.length === 0 && (
              <div className="empty-state">
                <span className="empty-state-icon"><ShieldCheck aria-hidden="true" /></span>
                <h2>A quiet start</h2>
                <p>Your conversation is ready. Send a message whenever you’re ready.</p>
              </div>
            )}
            {messages.map((message, index) => {
              const time = new Date(message.sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
              const startsNewDay = index === 0
                || new Date(messages[index - 1].sentAt).toDateString() !== new Date(message.sentAt).toDateString();
              return (
                <div key={message.id}>
                  {startsNewDay && <div className="day-separator"><span>{getDayLabel(message.sentAt)}</span></div>}
                  <div className={message.own ? 'message-row own' : 'message-row'}>
                    {!message.own && isGroup && <span className="avatar avatar-blue" aria-hidden="true">{message.sender.slice(0, 1)}</span>}
                    <article className={message.own ? 'message own' : 'message'}>
                      {!message.own && isGroup && <p className="message-sender">{message.sender}</p>}
                      <p className="message-body">{message.content}</p>
                      <p className="message-meta">
                        <time dateTime={message.sentAt}>{time}</time>
                        {message.own && message.status && <><span aria-hidden="true">·</span><span>{message.status === 'read' ? 'Read' : message.status === 'delivered' ? 'Delivered' : 'Sent'}</span><CheckCheck aria-label={message.status === 'read' ? 'Read' : 'Sent'} /></>}
                      </p>
                      <details className="message-menu">
                        <summary aria-label={`Actions for message ${index + 1}`}><MoreHorizontal /></summary>
                        <div className="message-menu-popover">
                          {message.own && <button className="danger" type="button" onClick={() => setMessages((current) => current.filter((item) => item.id !== message.id))}><Trash2 />Delete</button>}
                          {!message.own && <button type="button" onClick={() => setReportTarget({ type: 'MESSAGE', messageId: message.id })}><Flag />Report</button>}
                        </div>
                      </details>
                    </article>
                  </div>
                </div>
              );
            })}
            {typingNames.length > 0 && !blocked && (
              <div className="typing-indicator" aria-label={`${typingNames.join(', ')} ${typingNames.length === 1 ? 'is' : 'are'} typing`}>
                <span className="typing-dots" aria-hidden="true"><span /><span /><span /></span>
                {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…
              </div>
            )}
            <div ref={endRef} />
          </section>
        )}

        <div className="composer-wrap">
          {blocked ? (
            <div className="blocked-composer">You’ve blocked this person. Unblock them to send a message.</div>
          ) : (
            <form className="composer" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor="message-draft">Write a message</label>
              <textarea
                id="message-draft"
                value={draft}
                maxLength={2000}
                rows={1}
                placeholder="Write a message…"
                onChange={(event) => updateDraft(event.target.value)}
                onKeyDown={handleKeyDown}
              />
              <div className="composer-actions">
                <span aria-live="polite">{draft.length}/2000</span>
                <button type="submit" disabled={!draft.trim() || draft.length > 2000} aria-label="Send message"><Send aria-hidden="true" /><span>Send</span></button>
              </div>
            </form>
          )}
        </div>
      </main>

      {reportTarget && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setReportTarget(null); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="report-title">
            <div className="dialog-header">
              <div>
                <h2 id="report-title">
                  {reportTarget.type === 'MESSAGE' ? 'Report message' : 'Report conversation'}
                </h2>
                <p>Reports are reviewed by our moderation team and logged securely.</p>
              </div>
              <button className="icon-button" type="button" aria-label="Close report dialog" onClick={() => setReportTarget(null)}><X /></button>
            </div>
            <form onSubmit={(event) => void submitConversationReport(event)}>
              {[
                { value: 'HARASSMENT', label: 'Harassment or bullying' },
                { value: 'SPAM', label: 'Spam or unwanted messages' },
                { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate content' },
                { value: 'IMPERSONATION', label: 'Impersonation' },
                { value: 'OTHER', label: 'Something else' },
              ].map((option) => (
                <label className="radio-option" key={option.value}>
                  <input
                    type="radio"
                    name="report-reason"
                    value={option.value}
                    checked={reportReason === option.value}
                    onChange={() => setReportReason(option.value as ReportCategory)}
                    required
                  />
                  {option.label}
                </label>
              ))}
              <label className="field report-details-field">
                Additional details (optional)
                <textarea
                  maxLength={500}
                  value={reportDetails}
                  onChange={(event) => setReportDetails(event.target.value)}
                  placeholder="Share anything that may help our review."
                />
              </label>
              <div className="dialog-actions">
                <button className="button-secondary" type="button" onClick={() => setReportTarget(null)}>Cancel</button>
                <button className="button-primary" type="submit" disabled={!reportReason || submittingReport}>
                  {submittingReport ? 'Submitting…' : 'Submit report'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {toast && <div className="toast" role="status"><ShieldCheck aria-hidden="true" />{toast}</div>}
    </>
  );
}
