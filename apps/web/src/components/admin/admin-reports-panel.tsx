'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Eye, Search } from 'lucide-react';
import {
  getReportDetails,
  getReports,
  updateReport,
  type PaginationMeta,
  type ReportCategory,
  type ReportDetail,
  type ReportQueueItem,
  type ReportStatus,
} from '../../lib/admin-api';

type Props = {
  initialStatusFilter?: '' | ReportStatus;
  onNotify: (message: string) => void;
  onDataChanged: () => void;
  onInspectUser?: (userId: string) => void;
};

function reportBadgeClass(status: ReportStatus) {
  if (status === 'RESOLVED') return 'status-badge success';
  if (status === 'DISMISSED') return 'status-badge';
  if (status === 'UNDER_REVIEW') return 'status-badge warning';
  return 'status-badge danger';
}

export function AdminReportsPanel({
  initialStatusFilter = '',
  onNotify,
  onDataChanged,
  onInspectUser,
}: Props) {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ReportStatus>(initialStatusFilter);
  const [categoryFilter, setCategoryFilter] = useState<'' | ReportCategory>('');
  const [page, setPage] = useState(1);
  const [reports, setReports] = useState<ReportQueueItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<ReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [nextStatus, setNextStatus] = useState<ReportStatus>('RESOLVED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getReports({
        q: submittedQuery || undefined,
        status: statusFilter || undefined,
        category: categoryFilter || undefined,
        page,
        limit: 20,
      });
      setReports(data.reports);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reports');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, page, statusFilter, submittedQuery]);

  useEffect(() => {
    setPage(1);
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  async function inspectReport(reportId: string) {
    setSelectedId(reportId);
    setDetailLoading(true);
    try {
      const { report } = await getReportDetails(reportId);
      setSelectedDetail(report);
      setNextStatus(report.status === 'OPEN' ? 'RESOLVED' : report.status);
      setResolutionNote(report.resolutionNote ?? '');
    } catch (err) {
      setSelectedDetail(null);
      onNotify(err instanceof Error ? err.message : 'Could not load report details');
    } finally {
      setDetailLoading(false);
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSubmittedQuery(query.trim());
  }

  async function handleSaveReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDetail) return;
    setSaving(true);
    try {
      const { report } = await updateReport(selectedDetail.id, {
        status: nextStatus,
        resolutionNote: resolutionNote.trim() || undefined,
      });
      setReports((current) => current.map((item) => (item.id === report.id ? report : item)));
      setSelectedDetail((current) =>
        current && current.id === report.id
          ? {
              ...current,
              status: report.status,
              resolutionNote: report.resolutionNote,
              reviewedAt: report.reviewedAt,
              reviewedBy: report.reviewedBy,
            }
          : current,
      );
      onNotify(`Report marked ${report.status}.`);
      onDataChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update report');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-split">
      <section className="surface-card admin-list-card">
        <div className="admin-toolbar">
          <form className="admin-search-form" onSubmit={handleSearch}>
            <label className="conversation-search">
              <Search aria-hidden="true" />
              <span className="sr-only">Search reports</span>
              <input
                type="search"
                placeholder="Search reporter, target user, or resolution note"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button className="button-secondary" type="submit">Filter</button>
          </form>
          <div className="admin-filters">
            <select
              aria-label="Filter reports by status"
              className="form-select"
              value={statusFilter}
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value as '' | ReportStatus);
              }}
            >
              <option value="">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="UNDER_REVIEW">Under review</option>
              <option value="RESOLVED">Resolved</option>
              <option value="DISMISSED">Dismissed</option>
            </select>
            <select
              aria-label="Filter reports by category"
              className="form-select"
              value={categoryFilter}
              onChange={(event) => {
                setPage(1);
                setCategoryFilter(event.target.value as '' | ReportCategory);
              }}
            >
              <option value="">All categories</option>
              <option value="HARASSMENT">Harassment</option>
              <option value="SPAM">Spam</option>
              <option value="INAPPROPRIATE_CONTENT">Inappropriate content</option>
              <option value="IMPERSONATION">Impersonation</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>

        {loading && <p className="admin-state-pad" role="status">Loading reports…</p>}
        {!loading && error && (
          <div className="empty-state" role="alert">
            <h2>Reports unavailable</h2>
            <p>{error}</p>
            <button className="button-secondary" type="button" onClick={() => void loadReports()}>
              Retry
            </button>
          </div>
        )}
        {!loading && !error && (
          <>
            <div className="moderation-table-wrap">
              <table className="moderation-table">
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Category &amp; Target</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((report) => (
                    <tr key={report.id} className={selectedId === report.id ? 'selected' : ''}>
                      <td>
                        <button
                          className="report-select"
                          type="button"
                          onClick={() => void inspectReport(report.id)}
                        >
                          <strong>{report.id.slice(0, 10)}</strong>
                          <span>{new Date(report.createdAt).toLocaleString()}</span>
                        </button>
                      </td>
                      <td>
                        {report.category}
                        <span className="report-about">
                          {report.targetType}
                          {report.targetUser ? ` · @${report.targetUser.username}` : ''}
                          {report.hasTargetMessage ? ' · Reported message' : ''}
                        </span>
                      </td>
                      <td>
                        <span className={reportBadgeClass(report.status)}>{report.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reports.length && (
                <div className="empty-state">
                  <h2>No reports match</h2>
                  <p>Submitted user, conversation, and message reports appear here.</p>
                </div>
              )}
            </div>
            <div className="admin-pagination">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} reports)
              </span>
              <div className="admin-pagination-actions">
                <button
                  className="button-secondary"
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  className="button-secondary"
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <aside className="surface-card admin-inspector">
        {detailLoading && <p role="status">Loading reported content…</p>}
        {!detailLoading && !selectedDetail && (
          <div className="empty-state">
            <span className="empty-state-icon"><Eye aria-hidden="true" /></span>
            <h2>Select a report to inspect</h2>
            <p>
              Opening a report reveals only the single reported item and records an audit log
              entry. Surrounding messages and conversation lists are never shown.
            </p>
          </div>
        )}
        {!detailLoading && selectedDetail && (
          <div className="admin-inspector-body">
            <div>
              <span className={reportBadgeClass(selectedDetail.status)}>{selectedDetail.status}</span>
              <h2>{selectedDetail.category}</h2>
              <p className="report-detail-id">
                {selectedDetail.id} · submitted{' '}
                {new Date(selectedDetail.createdAt).toLocaleString()} by @
                {selectedDetail.reporter?.username ?? 'deleted account'}
              </p>
            </div>

            {selectedDetail.targetUser && (
              <div className="report-detail-section">
                <span>Reported account</span>
                <div className="admin-target-row">
                  <strong>
                    @{selectedDetail.targetUser.username} ({selectedDetail.targetUser.accountStatus})
                  </strong>
                  {onInspectUser && (
                    <button
                      className="button-secondary"
                      type="button"
                      onClick={() => onInspectUser(selectedDetail.targetUser!.id)}
                    >
                      Inspect User
                    </button>
                  )}
                </div>
              </div>
            )}

            {selectedDetail.targetMessage && (
              <div className="report-detail-section">
                <span>Single reported message (surrounding messages hidden)</span>
                <p>
                  <strong>@{selectedDetail.targetMessage.sender?.username ?? 'deleted'}:</strong>{' '}
                  {selectedDetail.targetMessage.content}
                </p>
              </div>
            )}

            <div className="report-detail-section">
              <span>Reporter details</span>
              <p>{selectedDetail.details || 'No additional details provided.'}</p>
            </div>

            {selectedDetail.reviewedBy && selectedDetail.reviewedAt && (
              <div className="report-detail-section">
                <span>Last reviewed</span>
                <p>
                  @{selectedDetail.reviewedBy.username} on{' '}
                  {new Date(selectedDetail.reviewedAt).toLocaleString()}
                </p>
              </div>
            )}

            <form className="admin-control-section" onSubmit={(event) => void handleSaveReport(event)}>
              <label className="field">
                Update status
                <select
                  className="form-select"
                  value={nextStatus}
                  onChange={(event) => setNextStatus(event.target.value as ReportStatus)}
                >
                  <option value="OPEN">OPEN</option>
                  <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="DISMISSED">DISMISSED</option>
                </select>
              </label>
              <label className="field">
                Resolution note (optional)
                <textarea
                  maxLength={500}
                  value={resolutionNote}
                  onChange={(event) => setResolutionNote(event.target.value)}
                  placeholder="Document the moderation decision…"
                />
              </label>
              <button className="button-primary" type="submit" disabled={saving}>
                <Check aria-hidden="true" /> {saving ? 'Saving…' : 'Save Review'}
              </button>
            </form>
          </div>
        )}
      </aside>
    </div>
  );
}
