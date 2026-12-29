'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../../../lib/api';

type Settings = Record<string, string | boolean>;

const choices = [
  ['profileVisibility', 'Profile visibility', 'Choose who can view your profile details.'],
  ['onlineVisibility', 'Online status', 'Control who can see when you are online.'],
  ['lastSeen', 'Last seen', 'Choose whether people can see when you were last active.'],
  ['messageRequests', 'Message requests', 'Choose who can start a new conversation with you.'],
];

const switches = [
  ['readReceipts', 'Read receipts', 'When off, other people won’t know when you’ve read their messages.'],
  ['searchableByName', 'Search by name', 'When off, people can still find you by your exact username.'],
];

export default function PrivacySettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessage('');
    apiFetch('/api/privacy')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Settings request failed')))
      .then((data: Settings) => { if (active) setSettings(data); })
      .catch(() => { if (active) setMessage('Could not load your settings. Try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  async function change(key: string, value: string | boolean) {
    try {
      const response = await apiFetch('/api/privacy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      if (!response.ok) {
        setMessage('Could not save this setting. Please try again.');
        return;
      }
      setSettings((old) => old ? { ...old, [key]: value } : old);
      setMessage('Saved');
    } catch {
      setMessage('Could not save this setting. Check your connection and try again.');
    }
  }

  if (loading) return <main className="page-content page-narrow"><div className="surface-card" role="status">Loading your privacy settings…</div></main>;
  if (!settings) {
    return (
      <main className="page-content page-narrow">
        <div className="surface-card empty-state" role="alert">
          <span className="empty-state-icon"><AlertCircle /></span><h2>Settings unavailable</h2><p>{message}</p>
          <button className="button-secondary" type="button" onClick={() => setReloadKey((value) => value + 1)}>Try again</button>
        </div>
      </main>
    );
  }

  return (
    <main className="page-content page-narrow">
      <header className="page-heading"><div><h1>Privacy settings</h1><p>You decide what others can see and how they can reach you.</p></div></header>
      <div className="privacy-note"><strong><ShieldCheck aria-hidden="true" /> Private defaults</strong><p>We start with the most private options. You can change them whenever you like.</p></div>
      <h2 className="section-title">Your visibility</h2>
      <section className="surface-card">
        {choices.map(([key, label, description]) => (
          <label key={key} className="setting-row">
            <span className="setting-copy"><strong>{label}</strong><span>{description}</span></span>
            <select className="form-select" value={String(settings[key])} aria-label={label} onChange={(event) => void change(key, event.target.value)}>
              <option value="NOBODY">Nobody</option>
              <option value="CONTACTS">Contacts</option>
              <option value="EVERYONE">Everyone</option>
            </select>
          </label>
        ))}
      </section>
      <h2 className="section-title">Conversation privacy</h2>
      <section className="surface-card">
        {switches.map(([key, label, description]) => (
          <div className="setting-row" key={key}>
            <span className="setting-copy"><strong>{label}</strong><span>{description}</span></span>
            <label className="toggle"><span className="sr-only">{label}</span>
              <input type="checkbox" role="switch" checked={Boolean(settings[key])} onChange={(event) => void change(key, event.target.checked)} />
              <span className="toggle-track" />
            </label>
          </div>
        ))}
      </section>
      <p className={message === 'Saved' ? 'form-success' : message ? 'form-error' : 'sr-only'} role="status">{message || 'No changes pending.'}</p>
    </main>
  );
}
