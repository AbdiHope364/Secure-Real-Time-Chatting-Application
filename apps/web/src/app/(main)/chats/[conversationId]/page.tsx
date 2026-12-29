'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useParams } from 'next/navigation';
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
import { getMessages, type ChatMessage } from '../../../../lib/api';

const conversationDetails: Record<string, { name: string; initials: string; group: boolean; avatar: string }> = {
  maya: { name: 'Maya Chen', initials: 'MC', group: false, avatar: '' },
  'security-team': { name: 'Security team', initials: 'ST', group: true, avatar: 'group-avatar' },
  leo: { name: 'Leo Martin', initials: 'LM', group: false, avatar: 'avatar-lilac' },
  sara: { name: 'Sara Kim', initials: 'SK', group: false, avatar: 'avatar-gold' },
};

function MessageSkeleton() {
  return (
    <div className="message-list" aria-label="Loading messages">
      <p className="state-message" role="status">Loading your conversation…</p>
      <div className="message" aria-hidden="true"><div className="skeleton-line" /><div className="skeleton-line short" /></div>
      <div className="message own" aria-hidden="true"><div className="skeleton-line" /><div className="skeleton-line short" /></div>
    </div>
  );
}

export default function ConversationPage() {
  const params = useParams<{ conversationId: string }>();
  const conversationId = params.conversationId;
  const details = conversationDetails[conversationId] ?? conversationDetails.maya;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [reportReason, setReportReason] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getMessages(conversationId)
      .then((items) => {
        if (active) setMessages(items);
      })
      .catch(() => {
        if (active) setError('We couldn’t load this conversation.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [conversationId, reloadKey]);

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
    setMessages((current) => [
      ...current,
      {
        id: `local-${Date.now()}`,
        sender: 'You',
        content,
        sentAt: new Date().toISOString(),
        own: true,
        status: 'sent',
      },
    ]);
    setDraft('');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportReason) return;
    setReportOpen(false);
    setReportReason('');
    setToast('Report preview submitted. No live report was sent.');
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

  const avatarClass = `avatar ${details.avatar}`.trim();

  return (
    <>
      <main className="chat-view" aria-label={`Conversation with ${details.name}`}>
        <header className="chat-header">
          <div className="chat-header-person">
            <Link className="icon-button chat-back" href="/chats" aria-label="Back to conversations"><ArrowLeft /></Link>
            <span className={avatarClass} aria-hidden="true">{details.initials}</span>
            <div className="chat-header-copy">
              <h1>{details.name}</h1>
              <p>{details.group ? 'Group conversation · 8 members' : <><span className="status-dot" aria-hidden="true" />Online</>}</p>
            </div>
          </div>
          <div className="chat-header-actions">
            <button className="icon-button" type="button" aria-label="Conversation details" title="Conversation details" onClick={() => setToast(details.group ? 'Group details are available in Groups.' : 'Your privacy settings control who can see your activity.')}><Info /></button>
            {!details.group && <button className="icon-button" type="button" aria-label={blocked ? 'Unblock this person' : 'Block this person'} title={blocked ? 'Unblock' : 'Block'} onClick={() => { setBlocked((current) => !current); setToast(blocked ? 'Unblocked in this preview; this change is not saved.' : 'Blocked in this preview; this change is not saved.'); }}><Shield /></button>}
            <button className="icon-button" type="button" aria-label="Report this conversation" title="Report conversation" onClick={() => setReportOpen(true)}><Flag /></button>
          </div>
        </header>

        {error && (
          <div className="reconnecting-banner" role="alert">
            <LoaderCircle aria-hidden="true" /> Reconnecting… {error}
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
                    {!message.own && details.group && <span className="avatar avatar-blue" aria-hidden="true">{message.sender.slice(0, 1)}</span>}
                    <article className={message.own ? 'message own' : 'message'}>
                      {!message.own && details.group && <p className="message-sender">{message.sender}</p>}
                      <p className="message-body">{message.content}</p>
                      <p className="message-meta">
                        <time dateTime={message.sentAt}>{time}</time>
                        {message.own && message.status && <><span aria-hidden="true">·</span><span>{message.status === 'read' ? 'Read' : message.status === 'delivered' ? 'Delivered' : 'Sent'}</span><CheckCheck aria-label={message.status === 'read' ? 'Read' : 'Sent'} /></>}
                      </p>
                      <details className="message-menu">
                        <summary aria-label={`Actions for message ${index + 1}`}><MoreHorizontal /></summary>
                        <div className="message-menu-popover">
                          {message.own && <button className="danger" type="button" onClick={() => setMessages((current) => current.filter((item) => item.id !== message.id))}><Trash2 />Delete</button>}
                          {!message.own && <button type="button" onClick={() => setReportOpen(true)}><Flag />Report</button>}
                        </div>
                      </details>
                    </article>
                  </div>
                </div>
              );
            })}
            {!details.group && !blocked && (
              <div className="typing-indicator" aria-label={`${details.name.split(' ')[0]} is typing`}>
                <span className="typing-dots" aria-hidden="true"><span /><span /><span /></span>
                {details.name.split(' ')[0]} is typing…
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
                onChange={(event) => setDraft(event.target.value)}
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

      {reportOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setReportOpen(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="report-title">
            <div className="dialog-header">
              <div><h2 id="report-title">Report conversation</h2><p>Reports are reviewed by our moderation team.</p></div>
              <button className="icon-button" type="button" aria-label="Close report dialog" onClick={() => setReportOpen(false)}><X /></button>
            </div>
            <form onSubmit={submitReport}>
              {['Harassment or bullying', 'Spam or unwanted messages', 'Inappropriate content', 'Something else'].map((reason) => (
                <label className="radio-option" key={reason}><input type="radio" name="report-reason" value={reason} checked={reportReason === reason} onChange={() => setReportReason(reason)} required />{reason}</label>
              ))}
              <label className="field report-details-field">Additional details (optional)<textarea maxLength={500} placeholder="Share anything that may help our review." /></label>
              <p className="preview-disclaimer">Reporting is not connected to the moderation service yet.</p>
              <div className="dialog-actions">
                <button className="button-secondary" type="button" onClick={() => setReportOpen(false)}>Cancel</button>
                <button className="button-primary" type="submit" disabled={!reportReason}>Submit report</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {toast && <div className="toast" role="status"><ShieldCheck aria-hidden="true" />{toast}</div>}
    </>
  );
}
