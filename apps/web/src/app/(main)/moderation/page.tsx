'use client';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { useCallback, useState } from 'react';
import { ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useAuthSession } from '../../../components/auth-session-provider';
import { LogoutButton } from '../../../components/logout-button';
import { AdminReportsPanel } from '../../../components/admin/admin-reports-panel';

export default function ModerationPage() {
  const { session } = useAuthSession();
  const [toast, setToast] = useState('');

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? '' : current));
    }, 3000);
  }, []);

  if (!session) return null;

  if (session.role !== 'ADMIN' && session.role !== 'MODERATOR') {
    notFound();
  }

  return (
    <main className="page-content moderation-page has-footer">
      <div className="dashboard-main">
        <header className="page-heading">
          <div>
            <h1>Moderation</h1>
            <p>Review live user, conversation, and message reports. Every decision is audit logged.</p>
          </div>
          <div className="admin-header-actions">
            <span className="status-badge success">
              <ShieldCheck aria-hidden="true" /> @{session.username} · {session.role}
            </span>
            {session.role === 'ADMIN' && (
              <Link className="button-secondary" href="/admin">
                <SlidersHorizontal aria-hidden="true" /> Open Admin Console
              </Link>
            )}
          </div>
        </header>

        <AdminReportsPanel onNotify={notify} onDataChanged={() => {}} />
      </div>

      <footer className="dashboard-footer">
        <LogoutButton className="button-danger" label="Log out" />
      </footer>

      {toast && (
        <div className="toast" role="status">
          <ShieldCheck aria-hidden="true" />
          {toast}
        </div>
      )}
    </main>
  );
import { ShieldAlert } from 'lucide-react';

export default function ModerationPage() {
  return <main className="page-content page-narrow"><header className="page-heading"><div><h1>Moderation</h1><p>Moderation reports are not available in this application yet.</p></div></header><section className="surface-card empty-state"><span className="empty-state-icon"><ShieldAlert /></span><h2>No moderation records</h2><p>There is no report service connected to this application.</p></section></main>;
}
