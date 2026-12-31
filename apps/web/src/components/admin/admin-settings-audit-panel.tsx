'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Search } from 'lucide-react';
import {
  getAdminAuditLogs,
  getAdminSettings,
  updateAdminSettings,
  type AdminAuditLog,
  type PaginationMeta,
} from '../../lib/admin-api';

type Props = {
  onNotify: (message: string) => void;
  onDataChanged: () => void;
};

export function AdminSettingsAuditPanel({ onNotify, onDataChanged }: Props) {
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maxGroupMembers, setMaxGroupMembers] = useState(50);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [auditQuery, setAuditQuery] = useState('');
  const [submittedAuditQuery, setSubmittedAuditQuery] = useState('');
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [logsLoading, setLogsLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    try {
      const { settings } = await getAdminSettings();
      setRegistrationEnabled(settings.registrationEnabled);
      setMaintenanceMode(settings.maintenanceMode);
      setMaintenanceMessage(settings.maintenanceMessage ?? '');
      setMaxGroupMembers(settings.maxGroupMembers);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load platform settings');
    } finally {
      setSettingsLoading(false);
    }
  }, [onNotify]);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const data = await getAdminAuditLogs({
        q: submittedAuditQuery || undefined,
        targetType: targetTypeFilter || undefined,
        page,
        limit: 20,
      });
      setLogs(data.logs);
      setPagination(data.pagination);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load audit logs');
    } finally {
      setLogsLoading(false);
    }
  }, [onNotify, page, submittedAuditQuery, targetTypeFilter]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingSettings(true);
    try {
      await updateAdminSettings({
        registrationEnabled,
        maintenanceMode,
        maintenanceMessage: maintenanceMessage.trim() ? maintenanceMessage.trim() : null,
        maxGroupMembers,
      });
      onNotify('Platform settings updated.');
      onDataChanged();
      await loadLogs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update platform settings');
    } finally {
      setSavingSettings(false);
    }
  }

  function handleAuditSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSubmittedAuditQuery(auditQuery.trim());
  }

  return (
    <div className="admin-stack">
      <section className="surface-card">
        <h2>Platform Controls</h2>
        <p>Enforced immediately by the API across registrations, groups, and request handling.</p>
        {settingsLoading ? (
          <p role="status">Loading platform settings…</p>
        ) : (
          <form onSubmit={(event) => void handleSaveSettings(event)}>
            <div className="setting-row">
              <span className="setting-copy">
                <strong>Allow new user registrations</strong>
                <span>When disabled, POST /api/auth/register rejects new sign-ups with 403.</span>
              </span>
              <label className="toggle">
                <span className="sr-only">Allow new user registrations</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={registrationEnabled}
                  onChange={(event) => setRegistrationEnabled(event.target.checked)}
                />
                <span className="toggle-track" />
              </label>
            </div>

            <div className="setting-row">
              <span className="setting-copy">
                <strong>Maintenance mode</strong>
                <span>
                  Non-admin requests outside auth/health return 503 while administrators retain full
                  platform access.
                </span>
              </span>
              <label className="toggle">
                <span className="sr-only">Maintenance mode</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={maintenanceMode}
                  onChange={(event) => setMaintenanceMode(event.target.checked)}
                />
                <span className="toggle-track" />
              </label>
            </div>

            <div className="admin-settings-fields">
              <label className="field">
                Maintenance notice (optional)
                <input
                  maxLength={240}
                  value={maintenanceMessage}
                  onChange={(event) => setMaintenanceMessage(event.target.value)}
                  placeholder="SecureChat is currently undergoing scheduled maintenance."
                />
              </label>
              <label className="field">
                Max group members (2–250)
                <input
                  type="number"
                  min={2}
                  max={250}
                  value={maxGroupMembers}
                  onChange={(event) => setMaxGroupMembers(Number(event.target.value) || 50)}
                />
              </label>
            </div>

            <button className="button-primary" type="submit" disabled={savingSettings}>
              <Check aria-hidden="true" /> {savingSettings ? 'Saving…' : 'Save Platform Settings'}
            </button>
          </form>
        )}
      </section>

      <section className="surface-card admin-list-card">
        <div className="admin-toolbar">
          <div>
            <h2>Immutable Admin &amp; Moderation Audit Log</h2>
          </div>
          <div className="admin-filters">
            <form className="admin-search-form" onSubmit={handleAuditSearch}>
              <label className="conversation-search">
                <Search aria-hidden="true" />
                <span className="sr-only">Search audit logs</span>
                <input
                  type="search"
                  placeholder="Search actor, action, or summary"
                  value={auditQuery}
                  onChange={(event) => setAuditQuery(event.target.value)}
                />
              </label>
              <button className="button-secondary" type="submit">Filter</button>
            </form>
            <select
              aria-label="Filter audit logs by target type"
              className="form-select"
              value={targetTypeFilter}
              onChange={(event) => {
                setPage(1);
                setTargetTypeFilter(event.target.value);
              }}
            >
              <option value="">All targets</option>
              <option value="USER">USER</option>
              <option value="REPORT">REPORT</option>
              <option value="SESSION">SESSION</option>
              <option value="RESERVATION">RESERVATION</option>
              <option value="SYSTEM">SYSTEM</option>
            </select>
          </div>
        </div>

        {logsLoading ? (
          <p className="admin-state-pad" role="status">Loading audit logs…</p>
        ) : (
          <>
            <div className="moderation-table-wrap">
              <table className="moderation-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td>{new Date(entry.createdAt).toLocaleString()}</td>
                      <td>@{entry.actorUsername}</td>
                      <td>
                        <span className="status-badge">{entry.action}</span>
                        <span className="report-about">
                          {entry.targetType}
                          {entry.targetId ? ` · ${entry.targetId.slice(0, 10)}` : ''}
                        </span>
                      </td>
                      <td>
                        {entry.summary}
                        {entry.metadata && (
                          <span className="report-about">
                            {JSON.stringify(entry.metadata)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!logs.length && (
                <div className="empty-state">
                  <h2>No audit logs found</h2>
                  <p>Administrative and moderation actions are logged here automatically.</p>
                </div>
              )}
            </div>
            <div className="admin-pagination">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} entries)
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
    </div>
  );
}
