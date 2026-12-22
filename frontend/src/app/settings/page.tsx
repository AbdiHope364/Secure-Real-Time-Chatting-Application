"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../../components/AuthProvider";
import { api, ApiError } from "../../lib/api";
import type { BlockEntry } from "../../lib/types";

export default function SettingsPage() {
  const { user, loading, setUser } = useAuth();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [blocks, setBlocks] = useState<BlockEntry[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    void (async () => {
      try {
        const data = await api.listBlocks();
        setBlocks(data.blocks);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load blocked users");
      }
    })();
  }, [user]);

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      const data = await api.updateMe(displayName.trim());
      setUser(data.user);
      setMessage("Display name updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  }

  async function handleUnblock(userId: string) {
    setError(null);
    try {
      await api.unblockUser(userId);
      setBlocks((prev) => prev.filter((b) => b.blockedId !== userId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to unblock user");
    }
  }

  if (loading || !user) {
    return (
      <main className="page-center">
        <p className="muted">Loading settings...</p>
      </main>
    );
  }

  return (
    <main className="container stack" style={{ gap: "1.25rem" }}>
      <div className="row-between">
        <h1 style={{ margin: 0, fontSize: "1.5rem" }}>Settings</h1>
        <Link href="/chat" className="btn btn-secondary btn-sm">
          Back to chat
        </Link>
      </div>

      {error && <div className="error-text">{error}</div>}
      {message && <div className="success-text">{message}</div>}

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Profile</h2>
        <form onSubmit={handleUpdateProfile} className="stack">
          <div>
            <label className="field-label" htmlFor="displayName">
              Display name
            </label>
            <input
              id="displayName"
              className="input"
              required
              maxLength={64}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="muted" style={{ fontSize: "0.85rem" }}>
            Username: @{user.username} · Email: {user.email}
          </div>
          <div>
            <button type="submit" className="btn" disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Blocked Users</h2>
        {blocks.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            You haven&apos;t blocked anyone.
          </p>
        ) : (
          <div className="stack" style={{ gap: "0.5rem" }}>
            {blocks.map((b) => (
              <div key={b.id} className="row-between">
                <span>
                  {b.blocked.displayName}{" "}
                  <span className="muted" style={{ fontSize: "0.85rem" }}>
                    @{b.blocked.username}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleUnblock(b.blockedId)}
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
