'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, MessageCircle, Search, ShieldCheck, UsersRound } from 'lucide-react';
import { apiFetch, getConversations, type Conversation, type Profile } from '../../../lib/api';

export default function DashboardPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch('/api/users/me').then((response) => { if (!response.ok) throw new Error(); return response.json() as Promise<Profile>; }),
      getConversations(),
    ]).then(([user, items]) => {
      if (active) { setProfile(user); setConversations(items); setError(false); }
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const name = profile?.fullName || profile?.username || 'Your account';
  const initials = name.slice(0, 2).toUpperCase();
  const unread = conversations.reduce((total, item) => total + item.unread, 0);

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <div className="dashboard-greeting"><p className="eyebrow">Your private space</p><h1>Good to see you, {name}.</h1><p>Keep in touch with the people who matter.</p></div>
        {profile && <Link className="dashboard-account" href="/profile" aria-label="View your profile"><span className="dashboard-avatar">{initials}<img src={`/api/users/${encodeURIComponent(profile.id)}/avatar`} alt="" onError={(event) => { event.currentTarget.remove(); }} /></span><span><strong>{name}</strong><small>@{profile.username}</small></span><ArrowRight aria-hidden="true" /></Link>}
      </header>

      {error ? <section className="dashboard-main-card empty-state" role="alert"><h2>Your dashboard could not load</h2><p>Check your connection and refresh this page.</p><button className="button-secondary" type="button" onClick={() => window.location.reload()}>Try again</button></section> : <>
        <section className="dashboard-summary" aria-label="Account overview">
          <div><span className="dashboard-summary-icon"><MessageCircle aria-hidden="true" /></span><strong>{loading ? '…' : conversations.length}</strong><small>Conversations</small></div>
          <div><span className="dashboard-summary-icon"><ShieldCheck aria-hidden="true" /></span><strong>{loading ? '…' : unread}</strong><small>Unread messages</small></div>
        </section>
        <section className="dashboard-main-card" aria-labelledby="recent-heading">
          <div className="dashboard-section-heading"><div><p className="eyebrow">Your inbox</p><h2 id="recent-heading">Recent conversations</h2></div><Link className="button-secondary" href="/chats">Open chats <ArrowRight aria-hidden="true" /></Link></div>
          {loading ? <p className="dashboard-loading" role="status">Loading your conversations…</p> : conversations.length ? <ul className="dashboard-conversations">{conversations.slice(0, 5).map((item) => <li key={item.id}><Link href={`/chats/${encodeURIComponent(item.id)}`}><span className="avatar">{item.name.slice(0, 2).toUpperCase()}</span><span><strong>{item.name}</strong><small>{item.preview || 'No messages yet'}</small></span>{item.unread > 0 && <b>{item.unread}</b>}</Link></li>)}</ul> : <div className="dashboard-empty-state"><span className="dashboard-empty-icon"><MessageCircle aria-hidden="true" /></span><h3>Your conversations will show up here</h3><p>Find someone by name or username to start a private conversation.</p><Link className="button-primary" href="/search"><Search aria-hidden="true" /> Find people</Link></div>}
        </section>
        <section className="dashboard-shortcuts" aria-label="Quick links">
          <Link className="dashboard-shortcut" href="/search"><span><Search aria-hidden="true" /></span><div><strong>Find people</strong><small>Search registered users</small></div><ArrowRight aria-hidden="true" /></Link>
          <Link className="dashboard-shortcut" href="/groups"><span><UsersRound aria-hidden="true" /></span><div><strong>Groups</strong><small>Group conversations</small></div><ArrowRight aria-hidden="true" /></Link>
          <Link className="dashboard-shortcut" href="/settings/privacy"><span><ShieldCheck aria-hidden="true" /></span><div><strong>Privacy settings</strong><small>Review your account controls</small></div><ArrowRight aria-hidden="true" /></Link>
        </section>
      </>}
    </main>
  );
}
