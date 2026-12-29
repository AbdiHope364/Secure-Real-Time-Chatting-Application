'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '../../../../lib/api';
import { useAuthSession } from '../../../../components/auth-session-provider';
import { AlertCircle, Laptop, MapPin, ShieldCheck, Smartphone } from 'lucide-react';

type ActiveSession = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  current: boolean;
};

type BlockedUser = { id: string; name: string; username: string };
const sampleBlockedUsers: BlockedUser[] = [
  { id: 'preview-1', name: 'Alex Morgan', username: 'quiet-oak' },
];

function deviceDescription(userAgent: string | null) {
  if (!userAgent) return { name: 'Unknown device', icon: Laptop };
  if (/android|iphone|ipad|mobile/i.test(userAgent)) return { name: /iphone/i.test(userAgent) ? 'iPhone' : /ipad/i.test(userAgent) ? 'iPad' : 'Mobile device', icon: Smartphone };
  const browser = /Firefox/i.test(userAgent) ? 'Firefox' : /Edg/i.test(userAgent) ? 'Microsoft Edge' : /Chrome/i.test(userAgent) ? 'Chrome' : /Safari/i.test(userAgent) ? 'Safari' : 'Web browser';
  return { name: `${browser} · Desktop`, icon: Laptop };
}

export default function SessionsPage() {
  const router = useRouter();
  const { logout } = useAuthSession();
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [revoking, setRevoking] = useState('');
  const [notice, setNotice] = useState('');
  const [blockedUsers, setBlockedUsers] = useState(sampleBlockedUsers);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiFetch('/api/sessions')
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load active sessions');
        return (await response.json()) as { sessions: ActiveSession[] };
      })
      .then((data) => { if (active) setSessions(data.sessions); })
      .catch(() => { if (active) setError('We couldn’t load your active sessions.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  async function revoke(session: ActiveSession) {
    setRevoking(session.id);
    setNotice('');
    try {
      const response = await apiFetch(`/api/sessions/${encodeURIComponent(session.id)}`, { method: 'DELETE' });
      if (!response.ok) {
        setNotice('Could not sign out this device. Please try again.');
        return;
      }
      if (session.current) {
        await logout();
        router.replace('/login');
        return;
      }
      setSessions((current) => current.filter((item) => item.id !== session.id));
      setNotice('Device signed out.');
    } catch {
      setNotice('Could not sign out this device. Check your connection and try again.');
    } finally {
      setRevoking('');
    }
  }

  return (
    <main className="page-content page-narrow">
      <header className="page-heading"><div><h1>Sessions &amp; blocked users</h1><p>Review devices signed in to your account.</p></div></header>
      <h2 className="section-title">Active sessions</h2>
      <section className="surface-card">
        {loading && <p role="status">Loading your devices…</p>}
        {!loading && error && <div className="empty-state" role="alert"><span className="empty-state-icon"><AlertCircle /></span><h2>Sessions unavailable</h2><p>{error}</p><button className="button-secondary" type="button" onClick={() => setReloadKey((value) => value + 1)}>Try again</button></div>}
        {!loading && !error && !sessions.length && <div className="empty-state"><span className="empty-state-icon"><ShieldCheck /></span><h2>No active sessions</h2><p>Only devices currently signed in will appear here.</p></div>}
        {!loading && !error && sessions.map((session) => {
          const device = deviceDescription(session.userAgent);
          const DeviceIcon = device.icon;
          return (
            <div className="row-card" key={session.id}>
              <span className="device-icon"><DeviceIcon aria-hidden="true" /></span>
              <div className="row-card-copy">
                <strong>{device.name} {session.current && <span className="status-badge success">This device</span>}</strong>
                <span>Last active {new Date(session.lastSeenAt).toLocaleString()}</span>
                <span className="location-note"><MapPin aria-hidden="true" /> Location isn’t collected</span>
              </div>
              <button className="button-secondary" type="button" disabled={revoking === session.id} onClick={() => void revoke(session)}>
                {revoking === session.id ? 'Signing out…' : 'Log out'}
              </button>
            </div>
          );
        })}
      </section>
      {notice && <p className={notice.endsWith('.') && notice.includes('Device') ? 'form-success' : 'form-error'} role="status">{notice}</p>}

      <h2 className="section-title">Blocked users</h2>
      <div className="inline-alert preview-alert"><ShieldCheck aria-hidden="true" /><span>Blocked user controls are a design preview and aren’t connected to a server endpoint.</span></div>
      <section className="surface-card">
        {blockedUsers.length ? (
          <ul className="user-result-list">
            {blockedUsers.map((user) => <li className="user-result" key={user.id}>
              <span className="avatar avatar-lilac" aria-hidden="true">{user.name.slice(0, 1)}</span>
              <span className="user-result-main"><strong>{user.name}</strong><span>@{user.username} · Sample blocked user</span></span>
              <button className="button-secondary" type="button" onClick={() => setBlockedUsers((current) => current.filter((entry) => entry.id !== user.id))}>Unblock</button>
            </li>)}
          </ul>
        ) : (
          <div className="empty-state"><span className="empty-state-icon"><ShieldCheck /></span><h2>No blocked users</h2><p>People you block will appear here, where you can unblock them at any time.</p></div>
        )}
      </section>
    </main>
  );
}
