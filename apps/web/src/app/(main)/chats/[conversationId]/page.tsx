'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, CheckCheck, LoaderCircle, MessageCircle, Send } from 'lucide-react';
import { getConversations, getMessages, sendMessage, type ChatMessage, type Conversation } from '../../../../lib/api';

export default function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const conversationId = params.conversationId;
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const refreshMessages = useCallback(async () => {
    const nextMessages = await getMessages(conversationId);
    setMessages((current) => current.length === nextMessages.length && current.at(-1)?.id === nextMessages.at(-1)?.id ? current : nextMessages);
  }, [conversationId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([getConversations(), getMessages(conversationId)])
      .then(([conversations, nextMessages]) => {
        if (!active) return;
        const selected = conversations.find((item) => item.id === conversationId);
        if (!selected) throw new Error('Conversation not found');
        setConversation(selected);
        setMessages(nextMessages);
      })
      .catch(() => { if (active) setError('This conversation could not be loaded. It may have been removed, or you may not have access.'); })
      .finally(() => { if (active) setLoading(false); });
    const timer = window.setInterval(() => { void refreshMessages().catch(() => {}); }, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [conversationId, refreshMessages]);

  useEffect(() => {
    if (!loading && !error) endRef.current?.scrollIntoView({ block: 'end' });
  }, [error, loading, messages]);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || sending || content.length > 2000) return;
    setSending(true);
    setSendError('');
    try {
      const saved = await sendMessage(conversationId, content);
      setMessages((current) => current.some((message) => message.id === saved.id) ? current : [...current, saved]);
      setDraft('');
    } catch {
      setSendError('Message was not sent. Check your connection and retry.');
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(); }
  }

  if (loading) return <main className="chat-view"><div className="message-list" role="status"><p className="state-message">Loading your conversation…</p><div className="message"><div className="skeleton-line" /><div className="skeleton-line short" /></div></div></main>;
  if (error || !conversation) return <main className="chat-view"><div className="empty-state"><span className="empty-state-icon"><MessageCircle /></span><h2>Conversation unavailable</h2><p>{error || 'This conversation is unavailable.'}</p><Link className="button-secondary" href="/chats">Back to chats</Link></div></main>;

  return (
    <main className="chat-view" aria-label={`Conversation with ${conversation.name}`}>
      <header className="chat-header">
        <div className="chat-header-person">
          <Link className="icon-button chat-back" href="/chats" aria-label="Back to conversations"><ArrowLeft /></Link>
          <span className="avatar" aria-hidden="true">{conversation.name.slice(0, 2).toUpperCase()}</span>
          <div className="chat-header-copy"><h1>{conversation.name}</h1><p>@{conversation.username}</p></div>
        </div>
      </header>
      <section className="message-list" aria-live="polite" aria-label="Messages">
        {messages.length === 0 && <div className="empty-state"><span className="empty-state-icon"><MessageCircle /></span><h2>Start the conversation</h2><p>Your messages are saved to your account.</p></div>}
        {messages.map((message, index) => {
          const time = new Date(message.sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          const date = new Date(message.sentAt);
          const previous = index > 0 ? new Date(messages[index - 1].sentAt) : null;
          const startsNewDay = !previous || previous.toDateString() !== date.toDateString();
          const day = date.toDateString() === new Date().toDateString() ? 'Today' : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
          return <div key={message.id}>{startsNewDay && <div className="day-separator"><span>{day}</span></div>}<div className={message.own ? 'message-row own' : 'message-row'}><article className={message.own ? 'message own' : 'message'}><p className="message-body">{message.content}</p><p className="message-meta"><time dateTime={message.sentAt}>{time}</time>{message.own && <><span aria-hidden="true">·</span><span>Sent</span><CheckCheck aria-label="Sent" /></>}</p></article></div></div>;
        })}
        <div ref={endRef} />
      </section>
      <div className="composer-wrap">
        {sendError && <p className="auth-error" role="alert">{sendError}</p>}
        <form className="composer" onSubmit={(event) => void submit(event)}>
          <label className="sr-only" htmlFor="message-draft">Write a message</label>
          <textarea id="message-draft" value={draft} maxLength={2000} rows={1} placeholder="Write a message…" onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown} />
          <div className="composer-actions"><span aria-live="polite">{draft.length}/2000</span><button type="submit" disabled={!draft.trim() || sending} aria-label="Send message">{sending ? <LoaderCircle aria-hidden="true" /> : <Send aria-hidden="true" />}<span>{sending ? 'Sending…' : 'Send'}</span></button></div>
        </form>
      </div>
    </main>
  );
}
