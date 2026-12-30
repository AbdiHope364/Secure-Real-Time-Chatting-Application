"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../../components/AuthProvider";
import { api, ApiError } from "../../lib/api";
import type { BlockEntry, PrivacyConsent, ReportEntry, SessionEntry } from "../../lib/types";

const CURRENT_POLICY_VERSION = "1.0";

export default function SettingsPage() {
  const { user, loading, setUser, logout } = useAuth();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [blocks, setBlocks] = useState<BlockEntry[]>([]);
  const [sessions, setSessions] = useState<SessionEntry[]>([]);
  const [consents, setConsents] = useState<PrivacyConsent[]>([]);
  const [myReports, setMyReports] = useState<ReportEntry[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isModerator = user?.role === "MODERATOR" || user?.role === "ADMIN";

  useEffect(() => {
    if (!loading && !user && !deleting) {
      router.replace("/login");
    }
  }, [loading, user, deleting, router]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    void (async () => {
      try {
        const [blocksData, sessionsData, consentsData, reportsData] = await Promise.all([
          api.listBlocks(),
          api.listSessions(),
          api.listConsents(),
          api.listMyReports(),
        ]);
        setBlocks(blocksData.blocks);
        setSessions(sessionsData.sessions);
        setConsents(consentsData.consents);
        setMyReports(reportsData.reports);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load settings");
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

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setChangingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      await logout();
      router.push("/login");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to change password");
    } finally {
      setChangingPassword(false);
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

  async function handleRevokeSession(sessionId: string) {
    setError(null);
    try {
      await api.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setMessage("Session revoked.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke session");
    }
  }

  async function handleRevokeAllSessions() {
    setError(null);
    try {
      await api.revokeAllSessions();
      await logout();
      router.push("/login");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke sessions");
    }
  }

  async function handleAcceptConsent() {
    setError(null);
    setMessage(null);
    try {
      const data = await api.acceptConsent(CURRENT_POLICY_VERSION);
      setConsents((prev) => {
        const rest = prev.filter((c) => c.policyVersion !== CURRENT_POLICY_VERSION);
        return [data.consent, ...rest];
      });
      setMessage(`Privacy policy v${CURRENT_POLICY_VERSION} accepted.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to record consent");
    }
  }

  async function handleRevokeConsent() {
    setError(null);
    setMessage(null);
    try {
      await api.revokeConsent(CURRENT_POLICY_VERSION);
      const revokedAt = new Date().toISOString();
      setConsents((prev) =>
        prev.map((c) =>
          c.policyVersion === CURRENT_POLICY_VERSION ? { ...c, revokedAt } : c,
        ),
      );
      setMessage(`Privacy policy v${CURRENT_POLICY_VERSION} consent revoked.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke consent");
    }
  }

  async function handleExportData() {
    setError(null);
    try {
      const payload = await api.exportMyData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "securechat-data-export.json";
      a.click();
      URL.revokeObjectURL(url);
      setMessage("Data export downloaded.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to export data");
    }
  }

  async function handleDeleteAccount() {
    setError(null);
    setDeleting(true);
    try {
      await api.deleteAccount();
      router.replace("/");
      await logout();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete account");
      setDeleting(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="page-center">
        <p className="muted">Loading settings...</p>
      </main>
    );
  }

  const hasCurrentConsent = consents.some(
    (c) => c.policyVersion === CURRENT_POLICY_VERSION && !c.revokedAt,
  );

  return (
    <main className="container stack" style={{ gap: "1.25rem" }}>
      <div className="row-between">
        <h1 style={{ margin: 0, fontSize: "1.5rem" }}>Settings</h1>
        <div className="row">
          {isModerator && (
            <Link href="/moderation" className="btn btn-secondary btn-sm">
              Moderation
            </Link>
          )}
          <Link href="/chat" className="btn btn-secondary btn-sm">
            Back to chat
          </Link>
        </div>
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
            Username: @{user.username} · Email: {user.email} · Role: {user.role}
          </div>
          <div>
            <button type="submit" className="btn" disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Change Password</h2>
        <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
          Changing your password revokes all active sessions and requires signing back in.
        </p>
        <form onSubmit={handleChangePassword} className="stack">
          <div>
            <label className="field-label" htmlFor="currentPassword">
              Current password
            </label>
            <input
              id="currentPassword"
              className="input"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="newPassword">
              New password (min 8 characters)
            </label>
            <input
              id="newPassword"
              className="input"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div>
            <button type="submit" className="btn" disabled={changingPassword}>
              {changingPassword ? "Updating..." : "Change password"}
            </button>
          </div>
        </form>
      </section>

      <section className="card stack">
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Active Sessions</h2>
          {sessions.length > 0 && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={handleRevokeAllSessions}
            >
              Sign out all sessions
            </button>
          )}
        </div>
        {sessions.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No active sessions found.
          </p>
        ) : (
          <div className="stack" style={{ gap: "0.5rem" }}>
            {sessions.map((s) => (
              <div key={s.id} className="row-between">
                <div style={{ fontSize: "0.85rem" }}>
                  <div>{s.userAgent ?? "Unknown device"}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {s.ipAddress ?? "Unknown IP"} · Started{" "}
                    {new Date(s.createdAt).toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleRevokeSession(s.id)}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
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

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Reports I Filed</h2>
        {myReports.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            You haven&apos;t submitted any reports.
          </p>
        ) : (
          <div className="stack" style={{ gap: "0.5rem" }}>
            {myReports.map((r) => (
              <div
                key={r.id}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "0.55rem",
                  padding: "0.65rem 0.8rem",
                  fontSize: "0.86rem",
                }}
              >
                <div className="row-between">
                  <strong>{r.reason}</strong>
                  <span className="muted" style={{ fontSize: "0.78rem" }}>
                    {r.status} · {new Date(r.createdAt).toLocaleDateString()}
                  </span>
                </div>
                {r.reportedUser && (
                  <div className="muted" style={{ fontSize: "0.8rem", marginTop: "0.15rem" }}>
                    Against @{r.reportedUser.username}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Privacy & Data</h2>
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <span className="muted" style={{ fontSize: "0.88rem" }}>
            {hasCurrentConsent
              ? `Privacy policy v${CURRENT_POLICY_VERSION} accepted.`
              : `Privacy policy v${CURRENT_POLICY_VERSION} not yet accepted.`}
          </span>
          {hasCurrentConsent ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleRevokeConsent}
            >
              Revoke consent
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={handleAcceptConsent}>
              Accept v{CURRENT_POLICY_VERSION}
            </button>
          )}
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportData}>
            Export my data (JSON)
          </button>
          {!confirmingDelete && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete account
            </button>
          )}
          <Link href="/privacy-policy" style={{ fontSize: "0.85rem" }}>
            Read privacy policy
          </Link>
        </div>

        {confirmingDelete && (
          <div className="confirm-box stack" style={{ gap: "0.6rem" }}>
            <div style={{ fontSize: "0.9rem" }}>
              <strong>Confirm account deletion:</strong> This permanently deactivates and
              anonymizes your profile and signs out all active sessions.
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={deleting}
                onClick={handleDeleteAccount}
              >
                {deleting ? "Deleting..." : "Yes, delete my account"}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
