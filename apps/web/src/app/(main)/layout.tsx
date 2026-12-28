'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthSession } from '../../components/auth-session-provider';

function LogoutButton() {
  const router = useRouter();
  const { logout } = useAuthSession();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    router.replace('/login');
  }

  return (
    <button className="rounded border px-3 py-1 disabled:opacity-50" type="button" onClick={handleLogout} disabled={loggingOut}>
      {loggingOut ? 'Signing out…' : 'Sign out'}
    </button>
  );
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, loading } = useAuthSession();

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, router, session]);

  if (loading) return <p className="p-6" role="status">Checking your session…</p>;
  if (!session) return null;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="SecureChat navigation">
        <div className="brand-row">
          <Link className="brand" href="/chats" aria-label="SecureChat chats">
            <span className="brand-mark" aria-hidden="true">S</span>
            <span>SecureChat</span>
          </Link>
          <Link className="icon-button" href="/groups/new" aria-label="Create group">+</Link>
        </div>

        <label className="conversation-search">
          <span className="sr-only">Search conversations</span>
          <input type="search" placeholder="Search conversations" />
        </label>

        <nav className="conversation-nav" aria-label="Conversations">
          <Link className={pathname === '/chats/maya' ? 'conversation active' : 'conversation'} href="/chats/maya">
            <span className="avatar" aria-hidden="true">MC</span>
            <span className="conversation-copy">
              <span className="conversation-name">Maya Chen <span className="online-dot" title="Online" /></span>
              <span className="conversation-preview">The new session is ready.</span>
            </span>
            <span className="unread-badge" aria-label="2 unread messages">2</span>
          </Link>
          <Link className={pathname === '/chats/security-team' ? 'conversation active' : 'conversation'} href="/chats/security-team">
            <span className="avatar group-avatar" aria-hidden="true">ST</span>
            <span className="conversation-copy">
              <span className="conversation-name">Security team</span>
              <span className="conversation-preview">Amina: I added the review notes.</span>
            </span>
          </Link>
          <Link className={pathname === '/chats/leo' ? 'conversation active' : 'conversation'} href="/chats/leo">
            <span className="avatar" aria-hidden="true">LM</span>
            <span className="conversation-copy">
              <span className="conversation-name">Leo Martin <span className="online-dot" title="Online" /></span>
              <span className="conversation-preview">See you tomorrow.</span>
            </span>
          </Link>
        </nav>

        <nav className="sidebar-footer" aria-label="Account">
          <Link className="sidebar-link" href="/search">Search people</Link>
          <Link className="sidebar-link" href="/profile">Profile</Link>
          <Link className="sidebar-link" href="/settings/privacy">Privacy</Link>
          <LogoutButton />
        </nav>
      </aside>
      <section className="main-panel">{children}</section>
    </div>
  );
}
