'use client';

import { notFound } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Database,
  Flag,
  KeyRound,
  LayoutDashboard,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuthSession } from '../../../components/auth-session-provider';
import { LogoutButton } from '../../../components/logout-button';
import { AdminOperationsPanel } from '../../../components/admin/admin-operations-panel';
import { AdminReportsPanel } from '../../../components/admin/admin-reports-panel';
import { AdminSettingsAuditPanel } from '../../../components/admin/admin-settings-audit-panel';
import { AdminUsersPanel } from '../../../components/admin/admin-users-panel';
import {
  cancelAdminUserDeletion,
  getAdminOverview,
  purgeExpiredSessions,
  purgeExpiredUsernameReservations,
  revokeAllNonAdminSessions,
  runAdminDeletionFinalizer,
  unsuspendAdminUser,
  updateAdminSettings,
  type AccountStatus,
  type AdminOverview,
  type ReportStatus,
} from '../../../lib/admin-api';

type AdminTab =
  | 'overview'
  | 'users'
  | 'reports'
  | 'operations'
  | 'settings';

function formatUptime(totalSeconds: number) {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${totalSeconds % 60}s`;
}

export default function AdminDashboardPage() {
  const { session } = useAuthSession();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busyControl, setBusyControl] = useState('');
  const [darkMode, setDarkMode] = useState(false);

  const [focusedUserId, setFocusedUserId] = useState<string | null>(null);
  const [initialUserStatusFilter, setInitialUserStatusFilter] = useState<'' | AccountStatus>('');
  const [initialReportStatusFilter, setInitialReportStatusFilter] = useState<'' | ReportStatus>('');
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);

  useEffect(() => {
    setDarkMode(window.localStorage.getItem('securechat-theme') === 'dark');
  }, []);

  function toggleTheme() {
    const next = !darkMode;
    window.localStorage.setItem('securechat-theme', next ? 'dark' : 'light');
    setDarkMode(next);
    window.dispatchEvent(new Event('securechat-theme-change'));
  }

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? '' : current));
    }, 3200);
  }, []);

  const loadOverview = useCallback(async () => {
    if (session?.role !== 'ADMIN') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setOverview(await getAdminOverview());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admin dashboard overview');
    } finally {
      setLoading(false);
    }
  }, [session?.role]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (!session) return null;

  if (session.role !== 'ADMIN') {
    notFound();
  }

  async function runQuickControl(
    key: string,
    action: () => Promise<string | void>,
    fallbackMessage: string,
  ) {
    setBusyControl(key);
    try {
      const customMessage = await action();
      notify(customMessage || fallbackMessage);
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Control action failed');
    } finally {
      setBusyControl('');
    }
  }

  function openTab(tab: AdminTab) {
    if (tab === 'users') {
      setInitialUserStatusFilter('');
    } else if (tab === 'reports') {
      setInitialReportStatusFilter('');
    }
    setActiveTab(tab);
  }

  function inspectUser(userId: string) {
    setFocusedUserId(userId);
    setActiveTab('users');
  }

  function openUsersByStatus(status: '' | AccountStatus) {
    setInitialUserStatusFilter(status);
    setFocusedUserId(null);
    setActiveTab('users');
  }

  function openReportsByStatus(status: '' | ReportStatus) {
    setInitialReportStatusFilter(status);
    setActiveTab('reports');
  }

  const navItems: Array<{
    id: AdminTab;
    label: string;
    description: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    {
      id: 'overview',
      label: 'Control Center',
      description: 'Live telemetry & policy switches',
      icon: LayoutDashboard,
    },
    {
      id: 'users',
      label: 'Accounts & Roles',
      description: 'Suspend, delete, roles & sessions',
      icon: Users,
      badge: overview?.users.total,
    },
    {
      id: 'reports',
      label: 'Moderation Queue',
      description: 'Audited single-report review',
      icon: Flag,
      badge: overview ? overview.reports.open + overview.reports.underReview : undefined,
    },
    {
      id: 'operations',
      label: 'Sessions & Cleanup',
      description: 'Active sessions, reservations & jobs',
      icon: KeyRound,
      badge: overview?.sessions.active,
    },
    {
      id: 'settings',
      label: 'Policies & Audit Log',
      description: 'Platform limits & immutable log',
      icon: SlidersHorizontal,
    },
  ];

  const activeNav = navItems.find((item) => item.id === activeTab)!;
  const openQueueCount = overview ? overview.reports.open + overview.reports.underReview : 0;

  return (
    <div className="admin-console-shell">
      <aside className="admin-sidebar" aria-label="Admin control navigation">
        <div className="admin-sidebar-brand">
          <span className="brand-mark" aria-hidden="true"><Shield /></span>
          <div>
            <strong>SecureChat</strong>
            <span>Platform Control · @{session.username}</span>
          </div>
        </div>

        <nav className="admin-sidebar-nav" aria-label="Control sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={activeTab === item.id ? 'admin-nav-item active' : 'admin-nav-item'}
                onClick={() => openTab(item.id)}
              >
                <Icon aria-hidden="true" />
                <span className="admin-nav-copy">
                  <strong>{item.label}</strong>
                  <span>{item.description}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="admin-tab-badge">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="admin-sidebar-guardrail">
          <strong><ShieldCheck aria-hidden="true" /> Privacy Boundary Active</strong>
          <p>
            Admin role controls accounts, policies, sessions, and security. Private chats,
            participants, and history cannot be accessed.
          </p>
        </div>

        <div className="admin-sidebar-footer">
          <button className="admin-util-link" type="button" onClick={toggleTheme}>
            {darkMode ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            {darkMode ? 'Light theme' : 'Dark theme'}
          </button>
        </div>
      </aside>

      <main className="admin-console-main has-footer">
        <div className="dashboard-main">
          <header className="admin-console-header">
            <div>
              <p className="eyebrow">Platform Administration</p>
              <h1>{activeNav.label}</h1>
              <p>{activeNav.description}</p>
            </div>
            <div className="admin-header-actions">
              {overview && (
                <>
                  <span
                    className={`status-badge ${overview.platformSettings.maintenanceMode ? 'warning' : 'success'}`}
                  >
                    <Server aria-hidden="true" />
                    {overview.platformSettings.maintenanceMode ? 'Maintenance (503)' : 'System Operational'}
                  </span>
                  <span
                    className={`status-badge ${overview.platformSettings.registrationEnabled ? 'success' : 'danger'}`}
                  >
                    {overview.platformSettings.registrationEnabled
                      ? 'Registrations Open'
                      : 'Registrations Paused'}
                  </span>
                </>
              )}
              <span className="status-badge">
                <ShieldCheck aria-hidden="true" /> @{session.username} · ADMIN
              </span>
              <button
                className="button-secondary"
                type="button"
                onClick={() => void loadOverview()}
                disabled={loading}
              >
                <RefreshCw aria-hidden="true" /> Refresh
              </button>
            </div>
          </header>

          {activeTab === 'overview' && (
            <div className="admin-stack">
              {loading && !overview && (
                <section className="surface-card" role="status">
                  Loading platform telemetry and controls…
                </section>
              )}
              {!loading && error && (
                <section className="surface-card empty-state" role="alert">
                  <span className="empty-state-icon"><ShieldAlert aria-hidden="true" /></span>
                  <h2>Control center unavailable</h2>
                  <p>{error}</p>
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={() => void loadOverview()}
                  >
                    Try again
                  </button>
                </section>
              )}
              {overview && (
                <>
                  <section className="admin-kpi-grid" aria-label="Platform telemetry">
                    <article className="surface-card admin-kpi-card">
                      <div className="admin-kpi-head">
                        <span>Accounts &amp; Growth</span>
                        <Users aria-hidden="true" />
                      </div>
                      <strong>{overview.users.total}</strong>
                      <p>
                        {overview.users.active} active · {overview.users.suspended} suspended ·{' '}
                        {overview.users.pendingDeletion} pending deletion
                      </p>
                      <div className="admin-kpi-foot">
                        <span>+{overview.users.newLast24h} today · +{overview.users.newLast7d} (7d)</span>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => openUsersByStatus('')}
                        >
                          Manage
                        </button>
                      </div>
                    </article>

                    <article className="surface-card admin-kpi-card">
                      <div className="admin-kpi-head">
                        <span>Sessions &amp; Auth Tokens</span>
                        <KeyRound aria-hidden="true" />
                      </div>
                      <strong>{overview.sessions.active}</strong>
                      <p>
                        {overview.sessions.adminActive} admin session(s) ·{' '}
                        {overview.security.activeResetTokens} active reset token(s)
                      </p>
                      <div className="admin-kpi-foot">
                        <span>{overview.sessions.stale} stale session(s) cleanable</span>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => setActiveTab('operations')}
                        >
                          Inspect
                        </button>
                      </div>
                    </article>

                    <article className="surface-card admin-kpi-card">
                      <div className="admin-kpi-head">
                        <span>Moderation Queue</span>
                        <Flag aria-hidden="true" />
                      </div>
                      <strong>{openQueueCount}</strong>
                      <p>
                        {overview.reports.open} open · {overview.reports.underReview} in review ·{' '}
                        {overview.reports.resolved} resolved
                      </p>
                      <div className="admin-kpi-foot">
                        <span>
                          {overview.reports.openByCategory.length > 0
                            ? overview.reports.openByCategory
                                .map((c) => `${c.category}: ${c.count}`)
                                .join(' · ')
                            : 'Queue clear'}
                        </span>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => openReportsByStatus('OPEN')}
                        >
                          Triage
                        </button>
                      </div>
                    </article>

                    <article className="surface-card admin-kpi-card">
                      <div className="admin-kpi-head">
                        <span>System Health</span>
                        <Database aria-hidden="true" />
                      </div>
                      <strong>
                        {overview.runtime.databaseStatus === 'connected' ? 'Healthy' : 'Degraded'}
                      </strong>
                      <p>
                        DB {overview.runtime.databaseStatus}
                        {overview.runtime.databaseLatencyMs !== null
                          ? ` (${overview.runtime.databaseLatencyMs} ms)`
                          : ''}{' '}
                        · {overview.runtime.memoryRssMb} MB RSS
                      </p>
                      <div className="admin-kpi-foot">
                        <span>
                          Uptime {formatUptime(overview.runtime.uptimeSeconds)} ·{' '}
                          {overview.usernameReservations} reserved names
                        </span>
                        <span>{overview.runtime.environment}</span>
                      </div>
                    </article>
                  </section>

                  <div className="admin-overview-grid">
                    <section className="surface-card">
                      <div className="admin-section-title">
                        <SlidersHorizontal aria-hidden="true" />
                        <h2>Live Policy Switches</h2>
                      </div>
                      <p className="admin-muted-small">
                        Changes apply immediately across API routes and are logged to the audit
                        trail.
                      </p>

                      <div className="setting-row">
                        <span className="setting-copy">
                          <strong>New User Registrations</strong>
                          <span>
                            {overview.platformSettings.registrationEnabled
                              ? 'Enabled — new accounts can register via POST /api/auth/register.'
                              : 'Paused — new sign-ups are blocked with HTTP 403.'}
                          </span>
                        </span>
                        <label className="toggle">
                          <span className="sr-only">Toggle new user registrations</span>
                          <input
                            type="checkbox"
                            role="switch"
                            disabled={Boolean(busyControl)}
                            checked={overview.platformSettings.registrationEnabled}
                            onChange={(event) => {
                              const next = event.target.checked;
                              void runQuickControl(
                                'reg',
                                () =>
                                  updateAdminSettings({ registrationEnabled: next }).then(
                                    () => undefined,
                                  ),
                                next
                                  ? 'New registrations enabled.'
                                  : 'New registrations paused.',
                              );
                            }}
                          />
                          <span className="toggle-track" />
                        </label>
                      </div>

                      <div className="setting-row">
                        <span className="setting-copy">
                          <strong>Maintenance Mode</strong>
                          <span>
                            {overview.platformSettings.maintenanceMode
                              ? 'Active — non-admin API traffic receives HTTP 503.'
                              : 'Off — platform operating normally for all users.'}
                          </span>
                        </span>
                        <label className="toggle">
                          <span className="sr-only">Toggle maintenance mode</span>
                          <input
                            type="checkbox"
                            role="switch"
                            disabled={Boolean(busyControl)}
                            checked={overview.platformSettings.maintenanceMode}
                            onChange={(event) => {
                              const next = event.target.checked;
                              void runQuickControl(
                                'maint',
                                () =>
                                  updateAdminSettings({ maintenanceMode: next }).then(
                                    () => undefined,
                                  ),
                                next
                                  ? 'Maintenance mode enabled (503 for non-admins).'
                                  : 'Maintenance mode disabled.',
                              );
                            }}
                          />
                          <span className="toggle-track" />
                        </label>
                      </div>

                      <div className="row-card">
                        <div className="row-card-copy">
                          <strong>Role Governance &amp; Group Cap</strong>
                          <span>
                            {overview.users.admins} admin(s), {overview.users.moderators}{' '}
                            moderator(s) · Max {overview.platformSettings.maxGroupMembers} members
                            per group
                          </span>
                        </div>
                        <button
                          className="button-secondary"
                          type="button"
                          onClick={() => setActiveTab('settings')}
                        >
                          Policy Settings
                        </button>
                      </div>
                    </section>

                    <section className="surface-card">
                      <div className="admin-section-title">
                        <AlertTriangle aria-hidden="true" />
                        <h2>Immediate Security &amp; Maintenance Controls</h2>
                      </div>
                      <p className="admin-muted-small">
                        Execute cleanup jobs or emergency session revocation directly.
                      </p>

                      <div className="admin-command-list">
                        <div className="row-card">
                          <div className="row-card-copy">
                            <strong>Purge Stale Sessions</strong>
                            <span>
                              {overview.sessions.stale} expired or revoked session record(s)
                            </span>
                          </div>
                          <button
                            className="button-secondary"
                            type="button"
                            disabled={Boolean(busyControl)}
                            onClick={() =>
                              void runQuickControl(
                                'purge-sessions',
                                async () => {
                                  const res = await purgeExpiredSessions();
                                  return `Purged ${res.deletedCount} stale session(s).`;
                                },
                                'Stale sessions purged.',
                              )
                            }
                          >
                            <Trash2 aria-hidden="true" />{' '}
                            {busyControl === 'purge-sessions'
                              ? 'Purging…'
                              : `Purge (${overview.sessions.stale})`}
                          </button>
                        </div>

                        <div className="row-card">
                          <div className="row-card-copy">
                            <strong>Purge Expired Username Reservations</strong>
                            <span>
                              {overview.security.expiredReservations} expired reservation(s)
                            </span>
                          </div>
                          <button
                            className="button-secondary"
                            type="button"
                            disabled={Boolean(busyControl)}
                            onClick={() =>
                              void runQuickControl(
                                'purge-reservations',
                                async () => {
                                  const res = await purgeExpiredUsernameReservations();
                                  return `Purged ${res.deletedCount} expired username reservation(s).`;
                                },
                                'Expired username reservations purged.',
                              )
                            }
                          >
                            <Archive aria-hidden="true" />{' '}
                            {busyControl === 'purge-reservations'
                              ? 'Cleaning…'
                              : `Clean (${overview.security.expiredReservations})`}
                          </button>
                        </div>

                        <div className="row-card">
                          <div className="row-card-copy">
                            <strong>Finalize Due Account Deletions</strong>
                            <span>
                              {overview.security.dueAccountDeletions} account(s) ready for
                              finalization
                            </span>
                          </div>
                          <button
                            className="button-primary"
                            type="button"
                            disabled={Boolean(busyControl)}
                            onClick={() =>
                              void runQuickControl(
                                'finalize',
                                async () => {
                                  const res = await runAdminDeletionFinalizer();
                                  return `Deletion finalizer: ${res.finalized} finalized, ${res.failed} failed.`;
                                },
                                'Account deletion finalizer completed.',
                              )
                            }
                          >
                            <Play aria-hidden="true" />{' '}
                            {busyControl === 'finalize'
                              ? 'Running…'
                              : `Run (${overview.security.dueAccountDeletions})`}
                          </button>
                        </div>

                        <div className="row-card">
                          <div className="row-card-copy">
                            <strong>Emergency Session Lockdown</strong>
                            <span>
                              Revoke all active USER &amp; MODERATOR sessions and disconnect sockets
                            </span>
                          </div>
                          <button
                            className="button-danger"
                            type="button"
                            disabled={Boolean(busyControl)}
                            onClick={() => setRevokeConfirmOpen(true)}
                          >
                            <KeyRound aria-hidden="true" /> Revoke Non-Admin
                          </button>
                        </div>
                      </div>
                    </section>
                  </div>

                  <div className="admin-overview-grid">
                    <section className="surface-card">
                      <div className="section-heading-row">
                        <div className="admin-section-title">
                          <ShieldAlert aria-hidden="true" />
                          <h2>Suspended Accounts ({overview.users.suspended})</h2>
                        </div>
                        <button
                          className="button-secondary"
                          type="button"
                          onClick={() => openUsersByStatus('SUSPENDED')}
                        >
                          View all
                        </button>
                      </div>
                      {overview.attention.suspendedUsers.length === 0 ? (
                        <p className="admin-muted-small">No suspended accounts currently.</p>
                      ) : (
                        <ul className="admin-mini-list">
                          {overview.attention.suspendedUsers.map((user) => (
                            <li key={user.id}>
                              <div>
                                <strong>@{user.username}</strong>
                                <span>{user.suspendedReason || 'Suspended'}</span>
                              </div>
                              <div className="admin-row-actions">
                                <button
                                  className="button-secondary"
                                  type="button"
                                  onClick={() => inspectUser(user.id)}
                                >
                                  Inspect
                                </button>
                                <button
                                  className="button-primary"
                                  type="button"
                                  disabled={Boolean(busyControl)}
                                  onClick={() =>
                                    void runQuickControl(
                                      `unsuspend-${user.id}`,
                                      () => unsuspendAdminUser(user.id).then(() => undefined),
                                      `Unsuspended @${user.username}.`,
                                    )
                                  }
                                >
                                  <UserCheck aria-hidden="true" /> Restore
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="surface-card">
                      <div className="section-heading-row">
                        <div className="admin-section-title">
                          <RotateCcw aria-hidden="true" />
                          <h2>Pending Deletions ({overview.users.pendingDeletion})</h2>
                        </div>
                        <button
                          className="button-secondary"
                          type="button"
                          onClick={() => openUsersByStatus('PENDING_DELETION')}
                        >
                          View all
                        </button>
                      </div>
                      {overview.attention.pendingDeletionUsers.length === 0 ? (
                        <p className="admin-muted-small">No pending account deletions.</p>
                      ) : (
                        <ul className="admin-mini-list">
                          {overview.attention.pendingDeletionUsers.map((user) => (
                            <li key={user.id}>
                              <div>
                                <strong>@{user.username}</strong>
                                <span>
                                  Due{' '}
                                  {user.deletionDueAt
                                    ? new Date(user.deletionDueAt).toLocaleDateString()
                                    : 'soon'}
                                </span>
                              </div>
                              <div className="admin-row-actions">
                                <button
                                  className="button-secondary"
                                  type="button"
                                  onClick={() => inspectUser(user.id)}
                                >
                                  Inspect
                                </button>
                                <button
                                  className="button-secondary"
                                  type="button"
                                  disabled={Boolean(busyControl)}
                                  onClick={() =>
                                    void runQuickControl(
                                      `cancel-del-${user.id}`,
                                      () => cancelAdminUserDeletion(user.id).then(() => undefined),
                                      `Cancelled deletion for @${user.username}.`,
                                    )
                                  }
                                >
                                  <RotateCcw aria-hidden="true" /> Cancel
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>

                  <section className="surface-card">
                    <div className="section-heading-row">
                      <div className="admin-section-title">
                        <Activity aria-hidden="true" />
                        <h2>Recent Audit Activity</h2>
                      </div>
                      <button
                        className="button-secondary"
                        type="button"
                        onClick={() => setActiveTab('settings')}
                      >
                        Full Audit Explorer
                      </button>
                    </div>
                    {overview.recentAuditLogs.length === 0 ? (
                      <p className="admin-muted-small">No administrative actions recorded yet.</p>
                    ) : (
                      <ul className="admin-mini-list">
                        {overview.recentAuditLogs.map((entry) => (
                          <li key={entry.id}>
                            <div>
                              <strong>{entry.summary}</strong>
                              <span>
                                @{entry.actorUsername} · {entry.action} ·{' '}
                                {new Date(entry.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <span className="status-badge">{entry.targetType}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              )}
            </div>
          )}

          {activeTab === 'users' && (
            <AdminUsersPanel
              currentUserId={session.userId}
              initialSelectedUserId={focusedUserId}
              initialStatusFilter={initialUserStatusFilter}
              onNotify={notify}
              onDataChanged={() => void loadOverview()}
            />
          )}

          {activeTab === 'reports' && (
            <AdminReportsPanel
              initialStatusFilter={initialReportStatusFilter}
              onNotify={notify}
              onDataChanged={() => void loadOverview()}
              onInspectUser={inspectUser}
            />
          )}

          {activeTab === 'operations' && (
            <AdminOperationsPanel
              onNotify={notify}
              onDataChanged={() => void loadOverview()}
              onInspectUser={inspectUser}
            />
          )}

          {activeTab === 'settings' && (
            <AdminSettingsAuditPanel
              onNotify={notify}
              onDataChanged={() => void loadOverview()}
            />
          )}
        </div>

        <footer className="dashboard-footer">
          <LogoutButton className="button-danger" label="Log out" />
        </footer>

        {revokeConfirmOpen && (
          <div
            className="dialog-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setRevokeConfirmOpen(false);
            }}
          >
            <section
              className="dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="revoke-lockdown-title"
            >
              <div className="dialog-header">
                <div>
                  <h2 id="revoke-lockdown-title">Revoke all non-admin sessions?</h2>
                  <p>
                    This immediately signs out all USER and MODERATOR accounts and disconnects their
                    active Socket.IO connections. Your admin session stays active.
                  </p>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Close confirmation dialog"
                  onClick={() => setRevokeConfirmOpen(false)}
                >
                  <X />
                </button>
              </div>
              <div className="dialog-actions">
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() => setRevokeConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  className="button-danger"
                  type="button"
                  disabled={Boolean(busyControl)}
                  onClick={() => {
                    void runQuickControl(
                      'revoke-non-admin',
                      async () => {
                        const res = await revokeAllNonAdminSessions();
                        setRevokeConfirmOpen(false);
                        return `Revoked ${res.revokedCount} session(s) across ${res.affectedUsers} account(s).`;
                      },
                      'Non-admin sessions revoked.',
                    );
                  }}
                >
                  <KeyRound aria-hidden="true" />{' '}
                  {busyControl === 'revoke-non-admin' ? 'Revoking…' : 'Confirm Lockdown'}
                </button>
              </div>
            </section>
          </div>
        )}

        {toast && (
          <div className="toast" role="status">
            <ShieldCheck aria-hidden="true" />
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}
