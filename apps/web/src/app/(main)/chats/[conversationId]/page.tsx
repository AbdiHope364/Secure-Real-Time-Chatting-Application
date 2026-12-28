"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { getMessages, type ChatMessage } from "../../../../lib/api";

type ConversationPageProps = {
  params: Promise<{ conversationId: string }>;
};

export default function ConversationPage({ params }: ConversationPageProps) {
  const [conversationId, setConversationId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve(params)
      .then((value) => {
        if (!active) return;
        setConversationId(value.conversationId);
      });
    return () => {
      active = false;
    };
  }, [params]);

  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    setLoading(true);
    setError("");
    getMessages(conversationId)
      .then((items) => {
        if (active) setMessages(items);
      })
      .catch(() => {
        if (active) setError("Could not load this conversation.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [conversationId, reloadKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function sendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const content = draft.trim();
    if (!content) return;
    setMessages((current) => [
      ...current,
      {
        id: `local-${Date.now()}`,
        sender: "You",
        content,
        sentAt: new Date().toISOString(),
        own: true,
        status: "sent",
      },
    ]);
    setDraft("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  const title = conversationId === "security-team"
    ? "Security team"
    : conversationId === "leo"
      ? "Leo Martin"
      : "Maya Chen";

  return (
    <main className="chat-view" aria-label={`Conversation with ${title}`}>
      <header className="chat-header">
        <div>
          <h1>{title}</h1>
          <p>{conversationId === "security-team" ? "Group conversation" : "Online"}</p>
        </div>
        <button className="icon-button" type="button" aria-label="Conversation information">i</button>
      </header>

      <section className="message-list" aria-live="polite" aria-label="Messages">
        {loading && <p className="state-message" role="status">Loading messages…</p>}
        {!loading && error && (
          <div className="state-message" role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => setReloadKey((value) => value + 1)}>Try again</button>
          </div>
        )}
        {!loading && !error && messages.length === 0 && (
          <p className="state-message">No messages yet. Start the conversation.</p>
        )}
        {!loading && messages.map((message) => (
          <article className={message.own ? "message own" : "message"} key={message.id}>
            {!message.own && <p className="message-sender">{message.sender}</p>}
            <p className="message-body">{message.content}</p>
            <p className="message-meta">
              {new Date(message.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              {message.own && message.status ? ` · ${message.status}` : ""}
            </p>
          </article>
        ))}
        <div ref={endRef} />
      </section>

      <form className="composer" onSubmit={sendMessage}>
        <label className="sr-only" htmlFor="message-draft">Message</label>
        <textarea
          id="message-draft"
          value={draft}
          maxLength={2000}
          rows={2}
          placeholder="Write a message"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="composer-actions">
          <span>{draft.length}/2000</span>
          <button type="submit" disabled={!draft.trim()}>Send</button>
        </div>
      </form>
    </main>
  );
}
