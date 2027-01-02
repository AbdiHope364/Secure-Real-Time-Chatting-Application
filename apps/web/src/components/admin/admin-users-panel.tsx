'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  KeyRound,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { UserRole } from '../auth-session-provider';
import {
  cancelAdminUserDeletion,
  deleteAdminUser,
  deleteAdminUserAvatar,
  getAdminUserDetails,
  getAdminUsers,
  revokeAdminUserSession,
  revokeAdminUserSessions,
  suspendAdminUser,
  unsuspendAdminUser,
  updateAdminUserRole,
  type AccountStatus,
  type AdminUserDetails,
  type AdminUserRow,
  type PaginationMeta,
} from '../../lib/admin-api';

type Props = {
  currentUserId: string;
  initialSelectedUserId?: string | null;
  initialStatusFilter?: '' | AccountStatus;
  onNotify: (message: string) => void;
  onDataChanged: () => void;
};

function statusBadgeClass(status: AccountStatus) {
  if (status === 'ACTIVE') return 'status-badge success';
  if (status === 'SUSPENDED') return 'status-badge danger';
  return 'status-badge warning';
}

function roleBadgeClass(role: UserRole) {
  if (role === 'ADMIN') return 'status-badge danger';
  if (role === 'MODERATOR') return 'status-badge warning';
  return 'status-badge';
}

export function AdminUsersPanel({
  currentUserId,
  initialSelectedUserId,
  initialStatusFilter = '',
  onNotify,
  onDataChanged,
}: Props) {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [statusFilter, setStatusFilter] = useState<'' | AccountStatus>(initialStatusFilter);
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedUserId ?? null);
  const [details, setDetails] = useState<AdminUserDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');

  const [suspendModalOpen, setSuspendModalOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  useEffect(() => {
    if (initialSelectedUserId) {
      setSelectedId(initialSelectedUserId);
    }
  }, [initialSelectedUserId]);

  useEffect(() => {
    setPage(1);
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getAdminUsers({
        q: submittedQuery || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
        page,
        limit: 15,
      });
      setUsers(data.users);
      setPagination(data.pagination);
      setSelectedId((current) => current ?? data.users[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load users');
    } finally {
      setLoading(false);
    }
  }, [page, roleFilter, statusFilter, submittedQuery]);

  const loadDetails = useCallback(async (userId: string | null) => {
    if (!userId) {
      setDetails(null);
      return;
    }
    setDetailsLoading(true);
    try {
      const data = await getAdminUserDetails(userId);
      setDetails(data.user);
    } catch (err) {
      setDetails(null);
      onNotify(err instanceof Error ? err.message : 'Could not load user details');
    } finally {
      setDetailsLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    void loadDetails(selectedId);
  }, [loadDetails, selectedId]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSubmittedQuery(query.trim());
  }

  async function runAction(actionName: string, task: () => Promise<void>, successMessage: string) {
    setBusyAction(actionName);
    try {
      await task();
      onNotify(successMessage);
      onDataChanged();
      await Promise.all([loadUsers(), loadDetails(selectedId)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyAction('');
    }
  }

  async function handleSuspendSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!details || suspendReason.trim().length < 3) return;
    await runAction(
      'suspend',
      async () => {
        await suspendAdminUser(details.id, suspendReason.trim());
        setSuspendModalOpen(false);
        setSuspendReason('');
      },
      `Suspended @${details.username} and revoked all sessions.`,
    );
  }

  async function handleDeleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!details || deleteConfirmText.trim() !== details.username) return;
    const deletedUsername = details.username;
    setBusyAction('delete');
    try {
      await deleteAdminUser(details.id);
      setDeleteConfirmOpen(false);
      setDeleteConfirmText('');
      setSelectedId(null);
      setDetails(null);
      onNotify(`Permanently deleted @${deletedUsername}.`);
      onDataChanged();
      await loadUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete user');
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div className="admin-split">
      <section className="surface-card admin-list-card">
        <div className="admin-toolbar">
          <form className="admin-search-form" onSubmit={handleSearch}>
            <label className="conversation-search">
              <Search aria-hidden="true" />
              <span className="sr-only">Search users</span>
              <input
                type="search"
                placeholder="Search username, name, or email"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button className="button-secondary" type="submit">Filter</button>
          </form>
            <div className="admin-filters">
            <select
              aria-label="Filter by role"
              className="form-select"
              value={roleFilter}
              onChange={(event) => {
                setPage(1);
                setRoleFilter(event.target.value as '' | UserRole);
              }}
            >
              <option value="">All roles</option>
              <option value="USER">User</option>
              <option value="MODERATOR">Moderator</option>
              <option value="ADMIN">Admin</option>
            </select>
            <select
              aria-label="Filter by account status"
              className="form-select"
              value={statusFilter}
              onChange={(event) => {
                setPage(1);
                setStatusFilter(event.target.value as '' | AccountStatus);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="PENDING_DELETION">Pending deletion</option>
              <option value="FINALIZING">Finalizing</option>
            </select>
          </div>
          <div className="admin-quick-chips" role="group" aria-label="Quick account filters">
            {[
              { label: 'All', role: '' as const, status: '' as const },
              { label: 'Active', role: '' as const, status: 'ACTIVE' as const },
              { label: 'Suspended', role: '' as const, status: 'SUSPENDED' as const },
              { label: 'Pending Deletion', role: '' as const, status: 'PENDING_DELETION' as const },
              { label: 'Admins', role: 'ADMIN' as const, status: '' as const },
              { label: 'Moderators', role: 'MODERATOR' as const, status: '' as const },
            ].map((chip) => {
              const active = roleFilter === chip.role && statusFilter === chip.status;
              return (
                <button
                  key={chip.label}
                  type="button"
                  className={active ? 'admin-chip active' : 'admin-chip'}
                  onClick={() => {
                    setPage(1);
                    setRoleFilter(chip.role);
                    setStatusFilter(chip.status);
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading && <p className="admin-state-pad" role="status">Loading accounts…</p>}
        {!loading && error && (
          <div className="empty-state" role="alert">
            <h2>Accounts unavailable</h2>
            <p>{error}</p>
            <button className="button-secondary" type="button" onClick={() => void loadUsers()}>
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
                    <th>Account</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Sessions &amp; Reports</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id} className={selectedId === user.id ? 'selected' : ''}>
                      <td>
                        <button
                          className="report-select"
                          type="button"
                          onClick={() => setSelectedId(user.id)}
                        >
                          <strong>@{user.username}</strong>
                          <span>{user.fullName} · {user.email}</span>
                        </button>
                      </td>
                      <td>
                        <span className={roleBadgeClass(user.role)}>{user.role}</span>
                      </td>
                      <td>
                        <span className={statusBadgeClass(user.accountStatus)}>
                          {user.accountStatus}
                        </span>
                      </td>
                      <td>
                        <span className="admin-muted-small">
                          {user.counts.activeSessions} active session(s)
                          {user.counts.reportsAgainst > 0
                            ? ` · ${user.counts.reportsAgainst} report(s)`
                            : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!users.length && (
                <div className="empty-state">
                  <h2>No matching accounts</h2>
                  <p>Adjust your search query or filters.</p>
                </div>
              )}
            </div>
            <div className="admin-pagination">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} users)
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
        {detailsLoading && <p role="status">Loading account inspector…</p>}
        {!detailsLoading && !details && (
          <div className="empty-state">
            <h2>Select an account</h2>
            <p>Inspect account state, active sessions, and administrative controls.</p>
          </div>
        )}
        {!detailsLoading && details && (
          <div className="admin-inspector-body">
            <div className="admin-inspector-head">
              <div>
                <div className="admin-badge-row">
                  <span className={roleBadgeClass(details.role)}>{details.role}</span>
                  <span className={statusBadgeClass(details.accountStatus)}>
                    {details.accountStatus}
                  </span>
                  {details.id === currentUserId && <span className="status-badge">You</span>}
                </div>
                <h2>@{details.username}</h2>
                <p className="admin-muted-small">
                  {details.fullName} · {details.email}
                </p>
                <p className="admin-muted-small">ID: {details.id}</p>
              </div>
            </div>

            {details.suspendedReason && (
              <div className="inline-alert">
                <ShieldAlert aria-hidden="true" />
                <span>
                  <strong>Suspended:</strong> {details.suspendedReason}
                </span>
              </div>
            )}

            <div className="admin-control-section">
              <h3>Role &amp; Account Controls</h3>
              <label className="field">
                Platform role
                <select
                  className="form-select"
                  value={details.role}
                  disabled={Boolean(busyAction) || details.accountStatus === 'FINALIZING'}
                  onChange={(event) => {
                    const nextRole = event.target.value as UserRole;
                    void runAction(
                      'role',
                      () => updateAdminUserRole(details.id, nextRole).then(() => undefined),
                      `Updated @${details.username} role to ${nextRole}.`,
                    );
                  }}
                >
                  <option value="USER">USER</option>
                  <option value="MODERATOR">MODERATOR</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </label>

              <div className="admin-action-grid">
                {details.accountStatus === 'SUSPENDED' ? (
                  <button
                    className="button-primary"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runAction(
                        'unsuspend',
                        () => unsuspendAdminUser(details.id).then(() => undefined),
                        `Restored @${details.username} to ACTIVE.`,
                      )
                    }
                  >
                    <UserCheck aria-hidden="true" />{' '}
                    {busyAction === 'unsuspend' ? 'Unsuspending…' : 'Unsuspend'}
                  </button>
                ) : (
                  <button
                    className="button-danger"
                    type="button"
                    disabled={
                      Boolean(busyAction) ||
                      details.id === currentUserId ||
                      details.accountStatus === 'FINALIZING'
                    }
                    onClick={() => setSuspendModalOpen(true)}
                  >
                    <Ban aria-hidden="true" /> Suspend
                  </button>
                )}

                {details.accountStatus === 'PENDING_DELETION' && (
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runAction(
                        'cancel-deletion',
                        () => cancelAdminUserDeletion(details.id).then(() => undefined),
                        `Cancelled pending deletion for @${details.username}.`,
                      )
                    }
                  >
                    <RotateCcw aria-hidden="true" />{' '}
                    {busyAction === 'cancel-deletion' ? 'Restoring…' : 'Restore Deletion'}
                  </button>
                )}

                <button
                  className="button-secondary"
                  type="button"
                  disabled={Boolean(busyAction) || details.sessions.length === 0}
                  onClick={() =>
                    void runAction(
                      'revoke-all',
                      () => revokeAdminUserSessions(details.id).then(() => undefined),
                      `Revoked all active sessions for @${details.username}.`,
                    )
                  }
                >
                  <KeyRound aria-hidden="true" />{' '}
                  {busyAction === 'revoke-all'
                    ? 'Revoking…'
                    : `Revoke Sessions (${details.sessions.length})`}
                </button>

                {details.hasAvatar && (
                  <button
                    className="button-secondary"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runAction(
                        'avatar',
                        () => deleteAdminUserAvatar(details.id),
                        `Removed avatar for @${details.username}.`,
                      )
                    }
                  >
                    <UserX aria-hidden="true" /> Remove Avatar
                  </button>
                )}

                <button
                  className="button-danger"
                  type="button"
                  disabled={Boolean(busyAction) || details.id === currentUserId}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  <Trash2 aria-hidden="true" /> Delete Account
                </button>
              </div>
            </div>

            <div className="admin-control-section">
              <h3>Active Sessions ({details.sessions.length})</h3>
              {details.sessions.length === 0 ? (
                <p className="admin-muted-small">No active sessions.</p>
              ) : (
                <ul className="admin-mini-list">
                  {details.sessions.map((session) => (
                    <li key={session.id}>
                      <div>
                        <strong>{session.userAgent?.slice(0, 48) || 'Unknown client'}</strong>
                        <span>Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
                      </div>
                      <button
                        className="button-secondary"
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void runAction(
                            `session-${session.id}`,
                            () => revokeAdminUserSession(details.id, session.id),
                            'Revoked session.',
                          )
                        }
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="admin-control-section">
              <h3>Privacy &amp; Metadata</h3>
              <p className="admin-muted-small">
                Joined {new Date(details.createdAt).toLocaleString()} · Bio:{' '}
                {details.bio ? details.bio : 'None'}
              </p>
              {details.privacy && (
                <p className="admin-muted-small">
                  Profile: {details.privacy.profileVisibility} · Online:{' '}
                  {details.privacy.onlineVisibility} · Searchable by name:{' '}
                  {details.privacy.searchableByName ? 'Yes' : 'No'}
                </p>
              )}
            </div>

            {details.reportsAgainst.length > 0 && (
              <div className="admin-control-section">
                <h3>Reports Against Account</h3>
                <ul className="admin-mini-list">
                  {details.reportsAgainst.map((report) => (
                    <li key={report.id}>
                      <div>
                        <strong>{report.category}</strong>
                        <span>
                          {report.status} · {new Date(report.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="status-badge">{report.targetType}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {details.auditLogs.length > 0 && (
              <div className="admin-control-section">
                <h3>Account Governance History</h3>
                <ul className="admin-mini-list">
                  {details.auditLogs.map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.summary}</strong>
                        <span>
                          @{entry.actorUsername} · {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <span className="status-badge">{entry.action}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </aside>

      {suspendModalOpen && details && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSuspendModalOpen(false);
          }}
        >
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="suspend-title">
            <div className="dialog-header">
              <div>
                <h2 id="suspend-title">Suspend @{details.username}</h2>
                <p>This immediately blocks sign-in and disconnects all active sessions.</p>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close suspend dialog"
                onClick={() => setSuspendModalOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={(event) => void handleSuspendSubmit(event)}>
              <label className="field">
                Suspension reason
                <textarea
                  required
                  minLength={3}
                  maxLength={240}
                  value={suspendReason}
                  onChange={(event) => setSuspendReason(event.target.value)}
                  placeholder="Describe the policy or security reason…"
                />
              </label>
              <div className="dialog-actions">
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() => setSuspendModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  className="button-danger"
                  type="submit"
                  disabled={suspendReason.trim().length < 3 || Boolean(busyAction)}
                >
                  <CheckCircle2 aria-hidden="true" /> Confirm Suspend
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {deleteConfirmOpen && details && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteConfirmOpen(false);
          }}
        >
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-user-title">
            <div className="dialog-header">
              <div>
                <h2 id="delete-user-title">Delete @{details.username}?</h2>
                <p>
                  This immediately removes the account, profile, sessions, and avatar, and reserves
                  the username. Type <strong>{details.username}</strong> to confirm.
                </p>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close delete dialog"
                onClick={() => setDeleteConfirmOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={(event) => void handleDeleteSubmit(event)}>
              <label className="field">
                Confirm username
                <input
                  required
                  value={deleteConfirmText}
                  onChange={(event) => setDeleteConfirmText(event.target.value)}
                  placeholder={details.username}
                />
              </label>
              <div className="dialog-actions">
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() => setDeleteConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  className="button-danger"
                  type="submit"
                  disabled={deleteConfirmText.trim() !== details.username || Boolean(busyAction)}
                >
                  <Trash2 aria-hidden="true" /> Permanently Delete
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
