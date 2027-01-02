'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Archive,
  CircleHelp,
  Flag,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { useAuthSession, type UserRole } from '../../components/auth-session-provider';
import { LogoutButton } from '../../components/logout-button';
import { useRealtime, SOCKET_EVENTS } from '../../components/realtime-provider';
import { getConversations, type Conversation } from '../../lib/api';

function MobileNav({ pathname, role }: { pathname: string; role?: UserRole }) {
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      <Link className={pathname.startsWith('/chats') ? 'active' : ''} href="/chats" aria-label="Chats">
        <MessageCircle aria-hidden="true" /><span>Chats</span>
      </Link>
      <Link className={pathname === '/dashboard' ? 'active' : ''} href="/dashboard" aria-label="Dashboard">
        <LayoutDashboard aria-hidden="true" /><span>Home</span>
      </Link>
      <Link className={pathname.startsWith('/search') ? 'active' : ''} href="/search" aria-label="Search">
        <Search aria-hidden="true" /><span>Search</span>
      </Link>
      <Link className={pathname.startsWith('/groups') ? 'active' : ''} href="/groups" aria-label="Groups">
        <UsersRound aria-hidden="true" /><span>Groups</span>
      </Link>
      {role === 'MODERATOR' && (
        <Link className={pathname.startsWith('/moderation') ? 'active' : ''} href="/moderation" aria-label="Moderation">
          <Flag aria-hidden="true" /><span>Moderate</span>
        </Link>
      )}
      <Link className={pathname.startsWith('/profile') || pathname.startsWith('/settings') ? 'active' : ''} href="/profile" aria-label="Profile and settings">
        <UserRound aria-hidden="true" /><span>Profile</span>
      </Link>
    </nav>
  );
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, loading } = useAuthSession();
  const { socket } = useRealtime();
  const [darkMode, setDarkMode] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationQuery, setConversationQuery] = useState('');
  const [conversationError, setConversationError] = useState(false);
  const [notification, setNotification] = useState<{ conversationId: string; sender: string; content: string } | null>(null);
  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const isConversation = pathname.startsWith('/chats/');
  const isChatSection = pathname === '/chats' || isConversation;
  const isAdminUser = session?.role === 'ADMIN';

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, router, session]);

  useEffect(() => {
    if (!loading && isAdminUser && !pathname.startsWith('/admin')) {
      router.replace('/admin');
    }
  }, [isAdminUser, loading, pathname, router]);

  useEffect(() => {
    const syncTheme = () => {
      setDarkMode(window.localStorage.getItem('securechat-theme') === 'dark');
    };
    syncTheme();
    window.addEventListener('securechat-theme-change', syncTheme);
    return () => window.removeEventListener('securechat-theme-change', syncTheme);
  }, []);

  const loadConversations = useCallback(async () => {
    if (isAdminUser) return;
    try {
      setConversations(await getConversations());
      setConversationError(false);
    } catch {
      setConversationError(true);
    }
  }, [isAdminUser]);

  useEffect(() => {
    if (!session || isAdminUser) return;
    let active = true;
    const refresh = () => getConversations().then((items) => {
      if (active) { setConversations(items); setConversationError(false); }
    }).catch(() => { if (active) setConversationError(true); });
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isAdminUser, pathname, session]);

  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => setNotification(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notification]);

  const visibleConversations = useMemo(() => conversations.filter((conversation) =>
    `${conversation.name} ${conversation.username} ${conversation.preview}`.toLowerCase().includes(conversationQuery.toLowerCase())), [conversationQuery, conversations]);

  useEffect(() => {
    if (!socket || isAdminUser) return;

    const updatePresence = (update: { userId: string; online?: boolean }) => {
      if (update.online !== undefined) {
        setPresence((current) => ({ ...current, [update.userId]: update.online! }));
      }
    };

    const refreshConversations = () => {
      void loadConversations();
    };

    const handleNewMessage = (message: { conversationId: string; sender: string; content: string; own: boolean }) => {
      void loadConversations();
      if (message.own || pathname === `/chats/${message.conversationId}`) return;
      setNotification({
        conversationId: message.conversationId,
        sender: message.sender,
        content: message.content,
      });
    };

    socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, updatePresence);
    socket.on(SOCKET_EVENTS.CONVERSATION_UPDATED, refreshConversations);
    socket.on(SOCKET_EVENTS.MESSAGE_NEW, handleNewMessage);

    return () => {
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATE, updatePresence);
      socket.off(SOCKET_EVENTS.CONVERSATION_UPDATED, refreshConversations);
      socket.off(SOCKET_EVENTS.MESSAGE_NEW, handleNewMessage);
    };
  }, [isAdminUser, loadConversations, socket]);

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

  if (isAdminUser) {
    if (!pathname.startsWith('/admin')) {
      return (
        <main className="page-content" role="status" aria-label="Opening control console">
          <div className="surface-card"><p>Opening control console…</p></div>
        </main>
      );
    }
    return (
      <div className={darkMode ? 'admin-workspace theme-dark' : 'admin-workspace'}>
        {children}
      </div>
    );
  }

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
          <Link className={pathname === '/dashboard' ? 'rail-link active' : 'rail-link'} href="/dashboard" aria-label="Dashboard" title="Dashboard"><LayoutDashboard /></Link>
          <Link className={pathname.startsWith('/chats') ? 'rail-link active' : 'rail-link'} href="/chats" aria-label="Chats" title="Chats"><MessageCircle /></Link>
          <Link className={pathname.startsWith('/search') ? 'rail-link active' : 'rail-link'} href="/search" aria-label="Search people" title="Search people"><Search /></Link>
          <Link className={pathname.startsWith('/groups') ? 'rail-link active' : 'rail-link'} href="/groups" aria-label="Groups" title="Groups"><UsersRound /></Link>
          <Link className={pathname.startsWith('/settings/sessions') ? 'rail-link active' : 'rail-link'} href="/settings/sessions" aria-label="Sessions and blocked users" title="Sessions"><Archive /></Link>
          {session.role === 'MODERATOR' && (
            <Link className={pathname.startsWith('/moderation') ? 'rail-link active' : 'rail-link'} href="/moderation" aria-label="Moderation" title="Moderation"><Flag /></Link>
          )}
        </nav>
        <div className="rail-bottom">
          <Link className={pathname.startsWith('/settings') ? 'rail-link active' : 'rail-link'} href="/settings/privacy" aria-label="Privacy settings" title="Privacy settings"><Settings /></Link>
          <Link className="rail-link" href="/privacy-policy" aria-label="Privacy policy" title="Privacy policy"><CircleHelp /></Link>
          <button className="rail-link" type="button" onClick={toggleTheme} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`} title={`${darkMode ? 'Light' : 'Dark'} mode`}>
            {darkMode ? <Sun /> : <Moon />}
          </button>
          <Link className="rail-profile" href="/profile" aria-label="Your profile">{initials}</Link>
          <LogoutButton className="rail-link" label="Sign out" iconOnly />
        </div>
      </aside>

      {isChatSection && (
        <aside className="conversation-panel" aria-label="Conversation list">
          <div className="list-heading">
            <div><h1>Messages</h1><p>Your conversations, kept private.</p></div>
            <div className="list-heading-actions">
              <Link className="icon-button" href="/search" aria-label="Start a conversation"><Search /></Link>
            </div>
          </div>
          <label className="conversation-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Search conversations</span>
            <input type="search" placeholder="Search conversations" value={conversationQuery} onChange={(event) => setConversationQuery(event.target.value)} />
          </label>
          <nav className="conversation-nav" aria-label="Conversations">
            {visibleConversations.map((conversation) => <Link className={pathname === `/chats/${conversation.id}` ? 'conversation active' : 'conversation'} href={`/chats/${encodeURIComponent(conversation.id)}`} key={conversation.id}>
              <span className={`avatar ${conversation.group ? 'group-avatar' : ''}`} aria-hidden="true"><img src={`/api/users/${encodeURIComponent(conversation.userId)}/avatar`} alt="" onError={(event) => { event.currentTarget.remove(); }} />{conversation.name.slice(0, 2).toUpperCase()}{conversation.otherUserId && presence[conversation.otherUserId] && <span className="online-dot" aria-label="Online" />}</span>
              <span className="conversation-copy"><span className="conversation-topline"><span className="conversation-name">{conversation.name}</span><time className="conversation-time">{new Date(conversation.lastMessageAt).toLocaleDateString()}</time></span><span className="conversation-preview">{conversation.preview || 'No messages yet'}</span></span>
              {conversation.unread > 0 && <span className="conversation-end"><span className="unread-badge" aria-label={`${conversation.unread} unread messages`}>{conversation.unread}</span></span>}
            </Link>)}
            {!visibleConversations.length && <div className="conversation-empty"><MessageCircle aria-hidden="true" /><p>{conversationError ? 'Could not load conversations.' : conversationQuery ? 'No conversations match your search.' : 'Your conversations will appear here.'}</p>{conversationError ? <button className="text-button" type="button" onClick={() => getConversations().then((items) => { setConversations(items); setConversationError(false); }).catch(() => setConversationError(true))}>Try again</button> : !conversationQuery && <Link href="/search">Find people</Link>}</div>}
          </nav>
        </aside>
      )}

      <section className="main-panel">{children}</section>
      {notification && (
        <button
          className="toast"
          type="button"
          onClick={() => {
            const conversationId = notification.conversationId;
            setNotification(null);
            router.push(`/chats/${encodeURIComponent(conversationId)}`);
          }}
          aria-label={`New message from ${notification.sender}. Open conversation`}
        >
          <MessageCircle aria-hidden="true" />
          <span><strong>{notification.sender}</strong>: {notification.content.slice(0, 90)}</span>
        </button>
      )}
      <MobileNav pathname={pathname} role={session.role} />
    </div>
  );
}
