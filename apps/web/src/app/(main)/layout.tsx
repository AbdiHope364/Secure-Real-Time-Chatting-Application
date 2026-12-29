'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Archive,
  Bell,
  CircleHelp,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  UsersRound,
} from 'lucide-react';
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
    <button className="rail-link" type="button" aria-label="Sign out" title="Sign out" onClick={handleLogout} disabled={loggingOut}>
      <LogOut aria-hidden="true" />
    </button>
  );
}

function MobileNav({ pathname }: { pathname: string }) {
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      <Link className={pathname.startsWith('/chats') ? 'active' : ''} href="/chats" aria-label="Chats">
        <MessageCircle aria-hidden="true" /><span>Chats</span>
      </Link>
      <Link className={pathname.startsWith('/search') ? 'active' : ''} href="/search" aria-label="Search">
        <Search aria-hidden="true" /><span>Search</span>
      </Link>
      <Link className={pathname.startsWith('/groups') ? 'active' : ''} href="/groups" aria-label="Groups">
        <UsersRound aria-hidden="true" /><span>Groups</span>
      </Link>
      <Link className={pathname.startsWith('/profile') || pathname.startsWith('/settings') ? 'active' : ''} href="/profile" aria-label="Profile and settings">
        <Settings aria-hidden="true" /><span>Settings</span>
      </Link>
    </nav>
  );
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, loading } = useAuthSession();
  const [darkMode, setDarkMode] = useState(false);
  const isConversation = pathname.startsWith('/chats/');
  const isChatSection = pathname === '/chats' || isConversation;

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, router, session]);

  useEffect(() => {
    setDarkMode(window.localStorage.getItem('securechat-theme') === 'dark');
  }, []);

  function toggleTheme() {
    setDarkMode((current) => {
      const next = !current;
      window.localStorage.setItem('securechat-theme', next ? 'dark' : 'light');
      return next;
    });
  }

  if (loading) {
    return (
      <main className="page-content" role="status" aria-label="Loading SecureChat">
        <div className="surface-card"><p>Preparing your private workspace…</p></div>
      </main>
    );
  }
  if (!session) return null;

  const initials = session.username.slice(0, 2).toUpperCase();
  const shellClass = [
    'app-shell',
    darkMode ? 'theme-dark' : '',
    isConversation ? 'chat-active' : '',
    isChatSection ? '' : 'section-shell',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <aside className="navigation-rail" aria-label="SecureChat navigation">
        <Link className="rail-brand" href="/chats" aria-label="SecureChat home">
          <span className="brand-mark" aria-hidden="true"><Shield /></span>
        </Link>
        <nav className="rail-nav" aria-label="Main navigation">
          <Link className={pathname.startsWith('/chats') ? 'rail-link active' : 'rail-link'} href="/chats" aria-label="Chats" title="Chats"><MessageCircle /></Link>
          <Link className={pathname.startsWith('/search') ? 'rail-link active' : 'rail-link'} href="/search" aria-label="Search people" title="Search people"><Search /></Link>
          <Link className={pathname.startsWith('/groups') ? 'rail-link active' : 'rail-link'} href="/groups" aria-label="Groups" title="Groups"><UsersRound /></Link>
          <Link className={pathname.startsWith('/settings/sessions') ? 'rail-link active' : 'rail-link'} href="/settings/sessions" aria-label="Sessions and blocked users" title="Sessions"><Archive /></Link>
        </nav>
        <div className="rail-bottom">
          <Link className={pathname.startsWith('/settings') ? 'rail-link active' : 'rail-link'} href="/settings/privacy" aria-label="Privacy settings" title="Privacy settings"><Settings /></Link>
          <Link className="rail-link" href="/privacy-policy" aria-label="Privacy policy" title="Privacy policy"><CircleHelp /></Link>
          <button className="rail-link" type="button" onClick={toggleTheme} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`} title={`${darkMode ? 'Light' : 'Dark'} mode`}>
            {darkMode ? <Sun /> : <Moon />}
          </button>
          <Link className="rail-profile" href="/profile" aria-label="Your profile">{initials}</Link>
          <LogoutButton />
        </div>
      </aside>

      {isChatSection && (
        <aside className="conversation-panel" aria-label="Conversation list">
          <div className="list-heading">
            <div><h1>Messages</h1><p>Your conversations, kept private.</p></div>
            <div className="list-heading-actions">
              <button className="icon-button" type="button" aria-label="Notifications"><Bell /></button>
              <Link className="icon-button" href="/groups/new" aria-label="Create a group"><Plus /></Link>
            </div>
          </div>
          <label className="conversation-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Search conversations</span>
            <input type="search" placeholder="Search conversations" />
          </label>
          <nav className="conversation-nav" aria-label="Conversations">
            <Link className={pathname === '/chats/maya' ? 'conversation active' : 'conversation'} href="/chats/maya">
              <span className="avatar">MC<span className="online-dot" aria-label="Online" /></span>
              <span className="conversation-copy">
                <span className="conversation-topline"><span className="conversation-name">Maya Chen</span><time className="conversation-time">9:42 AM</time></span>
                <span className="conversation-preview">The new session is ready.</span>
              </span>
              <span className="conversation-end"><span className="unread-badge" aria-label="2 unread messages">2</span></span>
            </Link>
            <Link className={pathname === '/chats/security-team' ? 'conversation active' : 'conversation'} href="/chats/security-team">
              <span className="avatar group-avatar">ST</span>
              <span className="conversation-copy">
                <span className="conversation-topline"><span className="conversation-name">Security team</span><time className="conversation-time">Yesterday</time></span>
                <span className="conversation-preview">Amina: I added the review notes.</span>
              </span>
            </Link>
            <Link className={pathname === '/chats/leo' ? 'conversation active' : 'conversation'} href="/chats/leo">
              <span className="avatar avatar-lilac">LM<span className="online-dot" aria-label="Online" /></span>
              <span className="conversation-copy">
                <span className="conversation-topline"><span className="conversation-name">Leo Martin</span><time className="conversation-time">Yesterday</time></span>
                <span className="conversation-preview">See you tomorrow.</span>
              </span>
            </Link>
            <Link className={pathname === '/chats/sara' ? 'conversation active' : 'conversation'} href="/chats/sara">
              <span className="avatar avatar-gold">SK</span>
              <span className="conversation-copy">
                <span className="conversation-topline"><span className="conversation-name">Sara Kim</span><time className="conversation-time">Mon</time></span>
                <span className="conversation-preview">Thanks for checking in 🌿</span>
              </span>
            </Link>
          </nav>
        </aside>
      )}

      <section className="main-panel">{children}</section>
      <MobileNav pathname={pathname} />
    </div>
  );
}
