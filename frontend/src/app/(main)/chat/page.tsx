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
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [reportingMsg, setReportingMsg] = useState<Message | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupCandidates, setGroupCandidates] = useState<PublicUser[]>([]);
  const [groupMembers, setGroupMembers] = useState<PublicUser[]>([]);
  const [groupSubmitting, setGroupSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const skipAutoScrollRef = useRef(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    currentUserIdRef.current = user?.id ?? null;
  }, [user]);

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
      socket.emit("presence:list", (ack: { ok: boolean; userIds?: string[] }) => {
        if (ack?.ok && ack.userIds) {
          setOnlineUserIds(ack.userIds);
        }
      });
      if (selectedIdRef.current) {
        socket.emit("conversation:join", { conversationId: selectedIdRef.current });
      }
    });

    socket.on("disconnect", () => {
      setSocketConnected(false);
    });

    socket.on("presence:update", (payload: { userId: string; online: boolean }) => {
      setOnlineUserIds((prev) => {
        if (payload.online) {
          return prev.includes(payload.userId) ? prev : [...prev, payload.userId];
        }
        return prev.filter((id) => id !== payload.userId);
      });
    });

    socket.on("message:new", (incoming: Message) => {
      const isSelected = incoming.conversationId === selectedIdRef.current;
      const isFromOther = incoming.senderId !== currentUserIdRef.current;

      setMessages((prev) => {
        if (!isSelected) return prev;
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev, incoming];
      });
      setConversations((prev) =>
        prev
          .map((c) => {
            if (c.id !== incoming.conversationId) return c;
            return {
              ...c,
              updatedAt: incoming.createdAt,
              messages: [incoming],
              unreadCount: isSelected
                ? 0
                : (c.unreadCount ?? 0) + (isFromOther ? 1 : 0),
            };
          })
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
      );
      if (isSelected && isFromOther) {
        void api.markConversationRead(incoming.conversationId).catch(() => {});
      }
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
      setNextCursor(null);
      return;
    }

    let cancelled = false;
    setTypingUsers([]);
    setEditingId(null);
    setReportingMsg(null);
    setNotice(null);
    setError(null);
    setNextCursor(null);
    setConversations((prev) =>
      prev.map((c) => (c.id === selectedId ? { ...c, unreadCount: 0 } : c)),
    );

    const socket = socketRef.current;
    socket?.emit("conversation:join", { conversationId: selectedId });

    void (async () => {
      try {
        const data = await api.listMessages(selectedId);
        if (!cancelled) {
          setMessages(data.messages);
          setNextCursor(data.nextCursor);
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
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const selectedOtherId =
    user && selectedConversation ? getOtherMemberId(selectedConversation, user.id) : null;
  const selectedOtherOnline = Boolean(selectedOtherId && onlineUserIds.includes(selectedOtherId));

  async function handleLoadOlder() {
    if (!selectedId || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    setError(null);
    try {
      const data = await api.listMessages(selectedId, nextCursor);
      skipAutoScrollRef.current = true;
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const older = data.messages.filter((m) => !existingIds.has(m.id));
        return [...older, ...prev];
      });
      setNextCursor(data.nextCursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load older messages");
    } finally {
      setLoadingOlder(false);
    }
  }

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

  async function handleSearchGroupUsers(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const data = await api.searchUsers(groupSearch.trim());
      setGroupCandidates(data.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "User search failed");
    }
  }

  function handleToggleGroupMember(candidate: PublicUser) {
    setGroupMembers((prev) =>
      prev.some((m) => m.id === candidate.id)
        ? prev.filter((m) => m.id !== candidate.id)
        : [...prev, candidate],
    );
  }

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    const title = groupTitle.trim();
    if (!title || groupMembers.length === 0) {
      setError("Enter a group title and select at least one member.");
      return;
    }

    setError(null);
    setNotice(null);
    setGroupSubmitting(true);
    try {
      const data = await api.createConversation({
        isGroup: true,
        title,
        memberIds: groupMembers.map((m) => m.id),
      });
      setConversations((prev) => [data.conversation, ...prev]);
      setSelectedId(data.conversation.id);
      setShowGroupModal(false);
      setGroupTitle("");
      setGroupSearch("");
      setGroupCandidates([]);
      setGroupMembers([]);
      setNotice(`Group "${title}" created.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create group");
    } finally {
      setGroupSubmitting(false);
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
    setNotice(null);
    try {
      await api.blockUser(otherId);
      setNotice("User blocked. Manage blocked users in Settings.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to block user");
    }
  }

  function handleOpenReport(msg: Message) {
    setError(null);
    setNotice(null);
    setReportingMsg(msg);
    setReportReason("");
    setReportDetails("");
  }

  async function handleSubmitReport(e: FormEvent) {
    e.preventDefault();
    if (!reportingMsg) return;
    const reason = reportReason.trim();
    if (reason.length < 3) {
      setError("Please provide a reason (at least 3 characters).");
      return;
    }

    setError(null);
    setNotice(null);
    setReportSubmitting(true);
    try {
      await api.createReport({
        messageId: reportingMsg.id,
        reportedUserId: reportingMsg.senderId,
        reason,
        ...(reportDetails.trim() ? { details: reportDetails.trim() } : {}),
      });
      setReportingMsg(null);
      setReportReason("");
      setReportDetails("");
      setNotice("Report submitted for moderation review.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to submit report");
    } finally {
      setReportSubmitting(false);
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

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setShowGroupModal(true);
              setGroupCandidates([]);
              setError(null);
            }}
          >
            + New group
          </button>

          {searchResults.length > 0 && (
            <div className="stack" style={{ gap: "0.3rem" }}>
              {searchResults.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="conversation-item row-between"
                  onClick={() => handleStartChat(u.id)}
                >
                  <span className="row" style={{ gap: "0.4rem" }}>
                    <span
                      className={`status-dot ${onlineUserIds.includes(u.id) ? "online" : ""}`}
                    />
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
              No conversations yet. Search for a user or create a group.
            </p>
          ) : (
            conversations.map((conv) => {
              const last = conv.messages[0];
              const preview = last
                ? last.deletedAt
                  ? "Message deleted"
                  : last.content
                : "No messages yet";
              const otherId = getOtherMemberId(conv, user.id);
              const isOnline = Boolean(otherId && onlineUserIds.includes(otherId));
              const unread = conv.id === selectedId ? 0 : conv.unreadCount ?? 0;

              return (
                <button
                  key={conv.id}
                  type="button"
                  className={`conversation-item ${conv.id === selectedId ? "active" : ""}`}
                  onClick={() => setSelectedId(conv.id)}
                >
                  <div className="row-between">
                    <span className="row" style={{ gap: "0.4rem", fontWeight: 500 }}>
                      {!conv.isGroup && (
                        <span className={`status-dot ${isOnline ? "online" : ""}`} />
                      )}
                      {getConversationTitle(conv, user.id)}
                    </span>
                    {unread > 0 && <span className="badge">{unread}</span>}
                  </div>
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
            <div className="row" style={{ gap: "0.45rem" }}>
              {selectedConversation && !selectedConversation.isGroup && (
                <span className={`status-dot ${selectedOtherOnline ? "online" : ""}`} />
              )}
              <strong>
                {selectedConversation
                  ? getConversationTitle(selectedConversation, user.id)
                  : "Select a conversation"}
              </strong>
            </div>
            {typingUsers.length > 0 ? (
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Typing...
              </div>
            ) : selectedConversation?.isGroup ? (
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                {selectedConversation.members.length} members
              </div>
            ) : selectedConversation ? (
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                {selectedOtherOnline ? "Online" : "Offline"}
              </div>
            ) : null}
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

        {notice && (
          <div style={{ padding: "0.6rem 1.25rem 0" }}>
            <div className="success-text row-between">
              <span>{notice}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setNotice(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <div className="messages-scroll">
          {selectedConversation && nextCursor && (
            <div style={{ display: "flex", justifyContent: "center" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loadingOlder}
                onClick={handleLoadOlder}
              >
                {loadingOlder ? "Loading..." : "Load older messages"}
              </button>
            </div>
          )}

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
                    <span>
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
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
                        onClick={() => handleOpenReport(msg)}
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

      {showGroupModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="group-modal-title"
          onClick={() => !groupSubmitting && setShowGroupModal(false)}
        >
          <div className="card modal-card stack" onClick={(e) => e.stopPropagation()}>
            <h2 id="group-modal-title" style={{ margin: 0, fontSize: "1.15rem" }}>
              Create Group Chat
            </h2>

            <form onSubmit={handleSearchGroupUsers} className="row">
              <input
                className="input"
                placeholder="Search users to add..."
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Find
              </button>
            </form>

            {groupCandidates.length > 0 && (
              <div className="stack" style={{ gap: "0.25rem", maxHeight: "150px", overflowY: "auto" }}>
                {groupCandidates.map((u) => {
                  const selected = groupMembers.some((m) => m.id === u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`conversation-item row-between ${selected ? "active" : ""}`}
                      onClick={() => handleToggleGroupMember(u)}
                    >
                      <span>
                        {u.displayName}{" "}
                        <span className="muted" style={{ fontSize: "0.78rem" }}>
                          @{u.username}
                        </span>
                      </span>
                      <span style={{ fontSize: "0.78rem" }}>{selected ? "Added" : "Add"}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {groupMembers.length > 0 && (
              <div className="row" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
                {groupMembers.map((m) => (
                  <span key={m.id} className="chip">
                    @{m.username}
                    <button
                      type="button"
                      aria-label={`Remove ${m.username}`}
                      onClick={() => handleToggleGroupMember(m)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form onSubmit={handleCreateGroup} className="stack">
              <div>
                <label className="field-label" htmlFor="group-title">
                  Group name
                </label>
                <input
                  id="group-title"
                  className="input"
                  required
                  maxLength={100}
                  placeholder="e.g., Security Study Group"
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                />
              </div>

              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={groupSubmitting}
                  onClick={() => setShowGroupModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-sm"
                  disabled={groupSubmitting || !groupTitle.trim() || groupMembers.length === 0}
                >
                  {groupSubmitting ? "Creating..." : "Create group"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reportingMsg && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-modal-title"
          onClick={() => !reportSubmitting && setReportingMsg(null)}
        >
          <div className="card modal-card stack" onClick={(e) => e.stopPropagation()}>
            <div>
              <h2 id="report-modal-title" style={{ margin: 0, fontSize: "1.15rem" }}>
                Report Message
              </h2>
              <p className="muted" style={{ marginTop: "0.3rem", fontSize: "0.85rem" }}>
                Moderators will review this message for policy violations.
              </p>
            </div>

            <div
              style={{
                background: "var(--bg)",
                border: "1px solid var(--border)",
                borderRadius: "0.5rem",
                padding: "0.55rem 0.75rem",
                fontSize: "0.86rem",
                maxHeight: "96px",
                overflowY: "auto",
              }}
            >
              {reportingMsg.content}
            </div>

            <form onSubmit={handleSubmitReport} className="stack">
              <div>
                <label className="field-label" htmlFor="report-reason">
                  Reason
                </label>
                <input
                  id="report-reason"
                  className="input"
                  required
                  minLength={3}
                  maxLength={120}
                  placeholder="e.g., Harassment, spam, phishing"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label" htmlFor="report-details">
                  Additional details (optional)
                </label>
                <textarea
                  id="report-details"
                  className="input"
                  rows={3}
                  maxLength={2000}
                  placeholder="Add helpful context for moderators..."
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                />
              </div>

              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={reportSubmitting}
                  onClick={() => setReportingMsg(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-danger btn-sm"
                  disabled={reportSubmitting || reportReason.trim().length < 3}
                >
                  {reportSubmitting ? "Submitting..." : "Submit report"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
