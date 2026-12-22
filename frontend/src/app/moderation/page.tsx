"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../components/AuthProvider";
import { api, ApiError } from "../../lib/api";
import type { AuditLogEntry, ReportEntry, ReportStatus } from "../../lib/types";

const STATUS_FILTERS: Array<ReportStatus | "ALL"> = [
  "ALL",
  "OPEN",
  "REVIEWING",
  "RESOLVED",
  "DISMISSED",
];

export default function ModerationPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<ReportStatus | "ALL">("OPEN");
  const [reports, setReports] = useState<ReportEntry[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isModerator = user?.role === "MODERATOR" || user?.role === "ADMIN";

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  const loadData = useCallback(async () => {
    if (!isModerator) return;
    setError(null);
    try {
      const [reportsData, auditData] = await Promise.all([
        api.listReports(statusFilter === "ALL" ? undefined : statusFilter),
        api.listAuditLogs(30),
      ]);
      setReports(reportsData.reports);
      setLogs(auditData.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load moderation data");
    }
  }, [isModerator, statusFilter]);

  useEffect(() => {
    if (user && isModerator) {
      void loadData();
    }
  }, [user, isModerator, loadData]);

  async function handleStatusChange(reportId: string, nextStatus: ReportStatus) {
    setError(null);
    try {
      await api.updateReportStatus(reportId, nextStatus);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update report status");
    }
  }

  if (loading || !user) {
    return (
      <main className="page-center">
        <p className="muted">Loading moderation dashboard...</p>
      </main>
    );
  }

  if (!isModerator) {
    return (
      <main className="page-center">
        <div className="card auth-card stack">
          <h1 style={{ margin: 0, fontSize: "1.3rem" }}>Access Restricted</h1>
          <p className="muted" style={{ margin: 0 }}>
            Moderator or admin permissions are required to view reports and audit logs.
          </p>
          <Link href="/chat" className="btn btn-secondary">
            Back to chat
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="container stack" style={{ gap: "1.25rem" }}>
      <div className="row-between">
        <h1 style={{ margin: 0, fontSize: "1.5rem" }}>Moderation & Audit</h1>
        <div className="row">
          <Link href="/settings" className="btn btn-secondary btn-sm">
            Settings
          </Link>
          <Link href="/chat" className="btn btn-secondary btn-sm">
            Back to chat
          </Link>
        </div>
      </div>

      {error && <div className="error-text">{error}</div>}

      <section className="card stack">
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Reports Queue</h2>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                className={`btn btn-sm ${statusFilter === filter ? "" : "btn-secondary"}`}
                onClick={() => setStatusFilter(filter)}
              >
                {filter}
              </button>
            ))}
          </div>
        </div>

        {reports.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No reports match this filter.
          </p>
        ) : (
          <div className="stack">
            {reports.map((report) => (
              <div
                key={report.id}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "0.6rem",
                  padding: "0.85rem",
                }}
                className="stack"
              >
                <div className="row-between">
                  <strong>{report.reason}</strong>
                  <span className="muted" style={{ fontSize: "0.8rem" }}>
                    {report.status} · {new Date(report.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: "0.85rem" }}>
                  Reporter: @{report.reporter.username}
                  {report.reportedUser ? ` · Reported: @${report.reportedUser.username}` : ""}
                </div>
                {report.message && (
                  <div
                    style={{
                      background: "var(--bg)",
                      padding: "0.5rem 0.7rem",
                      borderRadius: "0.45rem",
                      fontSize: "0.88rem",
                    }}
                  >
                    {report.message.deletedAt ? "(deleted message)" : report.message.content}
                  </div>
                )}
                {report.details && (
                  <div style={{ fontSize: "0.88rem" }}>{report.details}</div>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleStatusChange(report.id, "REVIEWING")}
                  >
                    Mark Reviewing
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleStatusChange(report.id, "RESOLVED")}
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleStatusChange(report.id, "DISMISSED")}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Recent Audit Logs</h2>
        {logs.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No audit events recorded yet.
          </p>
        ) : (
          <div className="stack" style={{ gap: "0.45rem" }}>
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="row-between"
                style={{
                  borderBottom: "1px solid var(--border)",
                  paddingBottom: "0.4rem",
                  fontSize: "0.85rem",
                }}
              >
                <span>
                  <strong>{entry.action}</strong>
                  {entry.actor ? ` by @${entry.actor.username}` : ""}
                  {entry.targetType ? ` (${entry.targetType})` : ""}
                </span>
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
