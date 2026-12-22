"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Socket } from "socket.io-client";
import { useAuth } from "../../../components/AuthProvider";
import { api, ApiError } from "../../../lib/api";
import { createChatSocket } from "../../../lib/socket";
import type { Conversation, Message, PublicUser } from "../../../lib/types";

function getConversationTitle(conversation: Conversation, currentUserId: string): string {
  if (conversation.isGroup) {
    return conversation.title ?? "Group chat";
  }
  const other = conversation.members.find((m) => m.userId !== currentUserId);
  return other ? other.user.displayName : "Direct chat";
}

function getOtherMemberId(conversation: Conversation, currentUserId: string): string | null {
  if (conversation.isGroup) return null;
  const other = conversation.members.find((m) => m.userId !== currentUserId);
  return other?.userId ?? null;
}

export default function ChatPage() {
  const { user, accessToken, loading, logout } = useAuth();
  const router = useRouter();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  const loadConversations = useCallback(async () => {
    try {
      const data = await api.listConversations();
      setConversations(data.conversations);
      setSelectedId((prev) => prev ?? data.conversations[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load conversations");
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadConversations();
  }, [user, loadConversations]);

  // Connect Socket.IO once authenticated
  useEffect(() => {
    if (!user || !accessToken) return;

    const socket = createChatSocket(accessToken);
    socketRef.current = socket;

    socket.on("connect", () => {
      setSocketConnected(true);
      if (selectedIdRef.current) {
        socket.emit("conversation:join", { conversationId: selectedIdRef.current });
      }
    });

    socket.on("disconnect", () => {
      setSocketConnected(false);
    });

    socket.on("message:new", (incoming: Message) => {
      setMessages((prev) => {
        if (incoming.conversationId !== selectedIdRef.current) return prev;
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev, incoming];
      });
      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === incoming.conversationId
              ? { ...c, updatedAt: incoming.createdAt, messages: [incoming] }
              : c,
          )
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
      );
    });

    socket.on("message:updated", (updated: Message) => {
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    });

    socket.on(
      "message:deleted",
      (payload: { id: string; conversationId: string; deletedAt: string }) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.id ? { ...m, content: "", deletedAt: payload.deletedAt } : m,
          ),
        );
      },
    );

    socket.on("typing:start", (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== selectedIdRef.current) return;
      setTypingUsers((prev) =>
        prev.includes(payload.userId) ? prev : [...prev, payload.userId],
      );
    });

    socket.on("typing:stop", (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== selectedIdRef.current) return;
      setTypingUsers((prev) => prev.filter((id) => id !== payload.userId));
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [user, accessToken]);

  // Load messages and join room when active conversation changes
  useEffect(() => {
    if (!user || !selectedId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setTypingUsers([]);
    setEditingId(null);
    setError(null);

    const socket = socketRef.current;
    socket?.emit("conversation:join", { conversationId: selectedId });

    void (async () => {
      try {
        const data = await api.listMessages(selectedId);
        if (!cancelled) {
          setMessages(data.messages);
          void api.markConversationRead(selectedId).catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load messages");
        }
      }
    })();

    return () => {
      cancelled = true;
      socket?.emit("conversation:leave", { conversationId: selectedId });
    };
  }, [user, selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const data = await api.searchUsers(searchQuery.trim());
      setSearchResults(data.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "User search failed");
    }
  }

  async function handleStartChat(targetUserId: string) {
    setError(null);
    try {
      const data = await api.createConversation({ isGroup: false, memberIds: [targetUserId] });
      setConversations((prev) => {
        const filtered = prev.filter((c) => c.id !== data.conversation.id);
        return [data.conversation, ...filtered];
      });
      setSelectedId(data.conversation.id);
      setSearchResults([]);
      setSearchQuery("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start conversation");
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    const socket = socketRef.current;
    if (!socket || !selectedId) return;

    socket.emit("typing:start", { conversationId: selectedId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("typing:stop", { conversationId: selectedId });
    }, 1200);
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !selectedId) return;

    setError(null);
    setDraft("");

    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit("typing:stop", { conversationId: selectedId });
      socket.emit(
        "message:send",
        { conversationId: selectedId, content },
        (ack: { ok: boolean; error?: string; message?: Message }) => {
          if (!ack.ok) {
            setError(ack.error ?? "Failed to send message");
            setDraft(content);
            return;
          }
          if (ack.message) {
            setMessages((prev) =>
              prev.some((m) => m.id === ack.message!.id) ? prev : [...prev, ack.message!],
            );
          }
        },
      );
      return;
    }

    try {
      const data = await api.sendMessage(selectedId, content);
      setMessages((prev) =>
        prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message],
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send message");
      setDraft(content);
    }
  }

  async function handleSaveEdit(messageId: string) {
    const content = editDraft.trim();
    if (!content) return;
    setError(null);
    try {
      const data = await api.editMessage(messageId, content);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? data.message : m)));
      setEditingId(null);
      setEditDraft("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to edit message");
    }
  }

  async function handleDeleteMessage(messageId: string) {
    setError(null);
    try {
      await api.deleteMessage(messageId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, content: "", deletedAt: new Date().toISOString() } : m,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete message");
    }
  }

  async function handleBlockOtherUser() {
    if (!user || !selectedConversation) return;
    const otherId = getOtherMemberId(selectedConversation, user.id);
    if (!otherId) return;
    setError(null);
    try {
      await api.blockUser(otherId);
      setError("User blocked. Manage blocked users in Settings.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to block user");
    }
  }

  async function handleReportMessage(msg: Message) {
    const reason = window.prompt("Reason for reporting this message (min 3 characters):");
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    try {
      await api.createReport({
        messageId: msg.id,
        reportedUserId: msg.senderId,
        reason: reason.trim(),
      });
      setError("Report submitted for moderation review.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to submit report");
    }
  }

  async function handleLogout() {
    await logout();
    router.push("/login");
  }

  if (loading || !user) {
    return (
      <main className="page-center">
        <p className="muted">Loading SecureChat...</p>
      </main>
    );
  }

  return (
    <div className="chat-shell">
      <aside className="chat-sidebar">
        <div className="chat-sidebar-header stack" style={{ gap: "0.5rem" }}>
          <div className="row-between">
            <strong>{user.displayName}</strong>
            <span className="row muted" style={{ fontSize: "0.78rem" }}>
              <span className={`status-dot ${socketConnected ? "online" : ""}`} />
              {socketConnected ? "Live" : "Offline"}
            </span>
          </div>
          <div className="muted" style={{ fontSize: "0.8rem" }}>
            @{user.username}
          </div>
          <div className="row">
            <Link href="/settings" className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
              Settings
            </Link>
            <button type="button" className="btn btn-danger btn-sm" onClick={handleLogout}>
              Log out
            </button>
          </div>
        </div>

        <div className="chat-sidebar-section stack" style={{ gap: "0.5rem" }}>
          <form onSubmit={handleSearch} className="row">
            <input
              className="input"
              placeholder="Find user..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-secondary btn-sm">
              Search
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="stack" style={{ gap: "0.3rem" }}>
              {searchResults.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="conversation-item row-between"
                  onClick={() => handleStartChat(u.id)}
                >
                  <span>
                    {u.displayName}{" "}
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      @{u.username}
                    </span>
                  </span>
                  <span style={{ fontSize: "0.78rem", color: "#60a5fa" }}>Chat</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="conversation-list">
          {conversations.length === 0 ? (
            <p className="muted" style={{ padding: "0.75rem", fontSize: "0.85rem" }}>
              No conversations yet. Search for a user to start chatting.
            </p>
          ) : (
            conversations.map((conv) => {
              const last = conv.messages[0];
              const preview = last
                ? last.deletedAt
                  ? "Message deleted"
                  : last.content
                : "No messages yet";
              return (
                <button
                  key={conv.id}
                  type="button"
                  className={`conversation-item ${conv.id === selectedId ? "active" : ""}`}
                  onClick={() => setSelectedId(conv.id)}
                >
                  <div style={{ fontWeight: 500 }}>{getConversationTitle(conv, user.id)}</div>
                  <div className="conversation-preview">{preview}</div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <main className="chat-main">
        <header className="chat-header row-between">
          <div>
            <strong>
              {selectedConversation
                ? getConversationTitle(selectedConversation, user.id)
                : "Select a conversation"}
            </strong>
            {typingUsers.length > 0 && (
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Typing...
              </div>
            )}
          </div>

          {selectedConversation && !selectedConversation.isGroup && (
            <button type="button" className="btn btn-danger btn-sm" onClick={handleBlockOtherUser}>
              Block user
            </button>
          )}
        </header>

        {error && (
          <div style={{ padding: "0.6rem 1.25rem 0" }}>
            <div className="error-text">{error}</div>
          </div>
        )}

        <div className="messages-scroll">
          {!selectedConversation ? (
            <p className="muted">Choose a conversation on the left or search for someone new.</p>
          ) : messages.length === 0 ? (
            <p className="muted">No messages yet. Say hello!</p>
          ) : (
            messages.map((msg) => {
              const isOwn = msg.senderId === user.id;
              const isDeleted = Boolean(msg.deletedAt);
              const isEditing = editingId === msg.id;

              return (
                <div key={msg.id} className={`message-bubble ${isOwn ? "own" : ""}`}>
                  <div className="message-meta">
                    <span>{msg.sender?.displayName ?? (isOwn ? "You" : "Member")}</span>
                    <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    {msg.editedAt && !isDeleted && <span>(edited)</span>}
                  </div>

                  {isDeleted ? (
                    <div className="message-deleted">Message deleted</div>
                  ) : isEditing ? (
                    <div className="stack" style={{ gap: "0.4rem" }}>
                      <input
                        className="input"
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                      />
                      <div className="row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleSaveEdit(msg.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {msg.content}
                    </div>
                  )}

                  {isOwn && !isDeleted && !isEditing && (
                    <div className="message-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditDraft(msg.content);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeleteMessage(msg.id)}
                      >
                        Delete
                      </button>
                    </div>
                  )}

                  {!isOwn && !isDeleted && (
                    <div className="message-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleReportMessage(msg)}
                      >
                        Report
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSendMessage} className="chat-composer row">
          <input
            className="input"
            placeholder={
              selectedConversation ? "Write a message..." : "Select a conversation first"
            }
            disabled={!selectedConversation}
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
          />
          <button type="submit" className="btn" disabled={!selectedConversation || !draft.trim()}>
            Send
          </button>
        </form>
      </main>
    </div>
  );
}
