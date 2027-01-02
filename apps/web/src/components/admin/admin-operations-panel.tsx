'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Play, Search, Trash2 } from 'lucide-react';
import {
  getAdminSessions,
  getAdminUsernameReservations,
  purgeExpiredSessions,
  purgeExpiredUsernameReservations,
  releaseAdminUsernameReservation,
  revokeAdminSession,
  runAdminDeletionFinalizer,
  type AdminSessionRow,
  type AdminUsernameReservation,
} from '../../lib/admin-api';

type Props = {
  onNotify: (message: string) => void;
  onDataChanged: () => void;
  onInspectUser: (userId: string) => void;
};

export function AdminOperationsPanel({ onNotify, onDataChanged, onInspectUser }: Props) {
  const [sessionQuery, setSessionQuery] = useState('');
  const [submittedSessionQuery, setSubmittedSessionQuery] = useState('');
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);

  const [reservationQuery, setReservationQuery] = useState('');
  const [submittedReservationQuery, setSubmittedReservationQuery] = useState('');
  const [reservations, setReservations] = useState<AdminUsernameReservation[]>([]);
  const [reservationsLoading, setReservationsLoading] = useState(true);

  const [busyAction, setBusyAction] = useState('');
  const [finalizerResult, setFinalizerResult] = useState<{
    claimed: number;
    finalized: number;
    failed: number;
  } | null>(null);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const data = await getAdminSessions({
        q: submittedSessionQuery || undefined,
        limit: 30,
      });
      setSessions(data.sessions);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load sessions');
    } finally {
      setSessionsLoading(false);
    }
  }, [onNotify, submittedSessionQuery]);

  const loadReservations = useCallback(async () => {
    setReservationsLoading(true);
    try {
      const data = await getAdminUsernameReservations({
        q: submittedReservationQuery || undefined,
        limit: 30,
      });
      setReservations(data.reservations);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load reservations');
    } finally {
      setReservationsLoading(false);
    }
  }, [onNotify, submittedReservationQuery]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    void loadReservations();
  }, [loadReservations]);

  function handleSessionSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedSessionQuery(sessionQuery.trim());
  }

  function handleReservationSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedReservationQuery(reservationQuery.trim());
  }

  async function handlePurgeSessions() {
    setBusyAction('purge');
    try {
      const { deletedCount } = await purgeExpiredSessions();
      onNotify(`Purged ${deletedCount} expired or revoked session record(s).`);
      onDataChanged();
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not purge sessions');
    } finally {
      setBusyAction('');
    }
  }

  async function handlePurgeReservations() {
    setBusyAction('purge-reservations');
    try {
      const { deletedCount } = await purgeExpiredUsernameReservations();
      onNotify(`Purged ${deletedCount} expired username reservation(s).`);
      onDataChanged();
      await loadReservations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not purge expired reservations');
    } finally {
      setBusyAction('');
    }
  }

  async function handleRunFinalizer() {
    setBusyAction('finalizer');
    try {
      const result = await runAdminDeletionFinalizer();
      setFinalizerResult(result);
      onNotify(
        `Deletion finalizer ran: ${result.finalized} finalized, ${result.failed} failed.`,
      );
      onDataChanged();
      await loadReservations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not run deletion finalizer');
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div className="admin-stack">
      <section className="surface-card">
        <div className="section-heading-row">
          <div>
            <h2>Maintenance &amp; Cleanup Jobs</h2>
            <p>Execute platform housekeeping jobs immediately and record them in the audit log.</p>
          </div>
          <div className="admin-row-actions">
            <button
              className="button-secondary"
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handlePurgeSessions()}
            >
              <Trash2 aria-hidden="true" /> Purge Expired Sessions
            </button>
            <button
              className="button-secondary"
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handlePurgeReservations()}
            >
              <Trash2 aria-hidden="true" /> Purge Expired Reservations
            </button>
            <button
              className="button-primary"
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleRunFinalizer()}
            >
              <Play aria-hidden="true" /> Finalize Due Account Deletions
            </button>
          </div>
        </div>
        {finalizerResult && (
          <p className="form-success" role="status">
            Last run: claimed {finalizerResult.claimed}, finalized {finalizerResult.finalized},
            failed {finalizerResult.failed}.
          </p>
        )}
      </section>

      <div className="admin-ops-grid">
        <section className="surface-card admin-list-card">
          <div className="admin-toolbar">
            <div>
              <h2>Active Sessions ({sessions.length})</h2>
            </div>
            <form className="admin-search-form" onSubmit={handleSessionSearch}>
              <label className="conversation-search">
                <Search aria-hidden="true" />
                <span className="sr-only">Search active sessions</span>
                <input
                  type="search"
                  placeholder="Username, email, or device"
                  value={sessionQuery}
                  onChange={(event) => setSessionQuery(event.target.value)}
                />
              </label>
              <button className="button-secondary" type="submit">Filter</button>
            </form>
          </div>

          {sessionsLoading ? (
            <p className="admin-state-pad" role="status">Loading active sessions…</p>
          ) : (
            <div className="moderation-table-wrap">
              <table className="moderation-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Client</th>
                    <th>Last Seen</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <tr key={session.id}>
                      <td>
                        <button
                          className="report-select"
                          type="button"
                          onClick={() => onInspectUser(session.user.id)}
                        >
                          <strong>@{session.user.username}</strong>
                          <span>{session.user.role}</span>
                        </button>
                      </td>
                      <td>
                        <span className="admin-muted-small">
                          {session.userAgent?.slice(0, 40) || 'Unknown client'}
                        </span>
                      </td>
                      <td>{new Date(session.lastSeenAt).toLocaleString()}</td>
                      <td>
                        <button
                          className="button-danger"
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setBusyAction(session.id);
                            void revokeAdminSession(session.id)
                              .then(async () => {
                                onNotify(`Revoked session for @${session.user.username}.`);
                                onDataChanged();
                                await loadSessions();
                              })
                              .catch((err) =>
                                onNotify(
                                  err instanceof Error ? err.message : 'Could not revoke session',
                                ),
                              )
                              .finally(() => setBusyAction(''));
                          }}
                        >
                          <KeyRound aria-hidden="true" /> Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!sessions.length && (
                <div className="empty-state">
                  <h2>No active sessions</h2>
                  <p>Active user sessions across the platform appear here.</p>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="surface-card admin-list-card">
          <div className="admin-toolbar">
            <div>
              <h2>Reserved Usernames ({reservations.length})</h2>
            </div>
            <form className="admin-search-form" onSubmit={handleReservationSearch}>
              <label className="conversation-search">
                <Search aria-hidden="true" />
                <span className="sr-only">Search reserved usernames</span>
                <input
                  type="search"
                  placeholder="Search reserved username"
                  value={reservationQuery}
                  onChange={(event) => setReservationQuery(event.target.value)}
                />
              </label>
              <button className="button-secondary" type="submit">Filter</button>
            </form>
          </div>

          {reservationsLoading ? (
            <p className="admin-state-pad" role="status">Loading reservations…</p>
          ) : (
            <div className="moderation-table-wrap">
              <table className="moderation-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Expires</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reservations.map((reservation) => (
                    <tr key={reservation.usernameNormalized}>
                      <td>
                        <strong>@{reservation.usernameNormalized}</strong>
                      </td>
                      <td>{new Date(reservation.expiresAt).toLocaleDateString()}</td>
                      <td>
                        <button
                          className="button-secondary"
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setBusyAction(reservation.usernameNormalized);
                            void releaseAdminUsernameReservation(reservation.usernameNormalized)
                              .then(async () => {
                                onNotify(
                                  `Released username @${reservation.usernameNormalized}.`,
                                );
                                onDataChanged();
                                await loadReservations();
                              })
                              .catch((err) =>
                                onNotify(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not release reservation',
                                ),
                              )
                              .finally(() => setBusyAction(''));
                          }}
                        >
                          Release
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!reservations.length && (
                <div className="empty-state">
                  <h2>No reserved usernames</h2>
                  <p>Usernames reserved after account deletion appear here.</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
