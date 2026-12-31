'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertCircle, Check, LockKeyhole, Shield, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import { LogoutButton } from '../../../components/logout-button';
import { apiFetch } from '../../../lib/api';

type Profile = { id: string; username: string; fullName?: string; bio?: string };

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);
  const [hasPicture, setHasPicture] = useState(true);
  const [previewUrl, setPreviewUrl] = useState('');
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const [passwordMessage, setPasswordMessage] = useState('');
  const [deletionDialog, setDeletionDialog] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [deletionMessage, setDeletionMessage] = useState('');
  const [requestingDeletion, setRequestingDeletion] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setProfileError('');
    apiFetch('/api/users/me')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Profile request failed')))
      .then((data: Profile) => { if (active) setProfile(data); })
      .catch(() => { if (active) setProfileError('We couldn’t load your profile.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function send(url: string, options: RequestInit) {
    try {
      const response = await apiFetch(url, options);
      setMessage(response.ok ? 'Your profile has been saved.' : 'Could not save your changes. Please try again.');
      return response.ok;
    } catch {
      setMessage('Could not save your changes. Check your connection and try again.');
      return false;
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    if (await send('/api/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: profile.fullName, bio: profile.bio }),
    })) setMessage('Profile updated.');
  }

  async function uploadPicture(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setMessage('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage('Choose an image smaller than 2 MB.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    const form = new FormData();
    form.append('avatar', file);
    if (await send('/api/users/me/avatar', { method: 'PUT', body: form })) {
      setHasPicture(true);
      setVersion((value) => value + 1);
      setPreviewUrl('');
      setMessage('Profile picture updated.');
    } else {
      setPreviewUrl('');
    }
  }

  async function removePicture() {
    if (await send('/api/users/me/avatar', { method: 'DELETE' })) {
      setHasPicture(false);
      setPreviewUrl('');
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwords.current.length < 1 || passwords.current.length > 128 || passwords.next.length < 8 || passwords.next.length > 128) {
      setPasswordMessage('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    try {
      const response = await apiFetch('/api/auth/password/change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: passwords.current, newPassword: passwords.next }),
      });
      if (response.status === 204) {
        window.location.assign('/login');
        return;
      }
      if (response.status === 400) {
        setPasswordMessage('Check the new password and try again.');
      } else if (response.status === 401) {
        setPasswordMessage('Your current password is incorrect.');
      } else if (response.status === 429) {
        setPasswordMessage('Too many password-change attempts. Please try again later.');
      } else {
        setPasswordMessage('We couldn’t change your password. Please try again.');
      }
    } catch {
      setPasswordMessage('We couldn’t change your password. Check your connection and try again.');
    }
  }

  async function requestAccountDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestingDeletion) return;
    if (currentPassword.length < 1 || currentPassword.length > 128) {
      setDeletionMessage('Enter your current password.');
      return;
    }

    setDeletionMessage('');
    setRequestingDeletion(true);
    try {
      const response = await apiFetch('/api/auth/account-deletion/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword }),
      });
      if (response.status === 204) {
        window.location.assign('/cancel-account-deletion?requested=1');
        return;
      }
      if (response.status === 400) {
        setDeletionMessage('Enter your current password and try again.');
      } else if (response.status === 401) {
        setDeletionMessage('Your current password is incorrect.');
      } else if (response.status === 403) {
        setDeletionMessage('Your request was not accepted. Please try again.');
      } else if (response.status === 429) {
        setDeletionMessage('Too many deletion requests. Please try again later.');
      } else {
        setDeletionMessage('We couldn’t request deletion. Please try again.');
      }
    } catch {
      setDeletionMessage('We couldn’t request deletion. Check your connection and try again.');
    } finally {
      setCurrentPassword('');
      setRequestingDeletion(false);
    }
  }

  if (loading) {
    return <main className="page-content page-narrow mx-auto"><div className="surface-card" role="status">Loading your profile…</div></main>;
  }
  if (!profile) {
    return <main className="page-content page-narrow"><div className="surface-card empty-state" role="alert"><span className="empty-state-icon"><AlertCircle /></span><h2>Profile unavailable</h2><p>{profileError}</p><button className="button-secondary" type="button" onClick={() => setReloadKey((value) => value + 1)}>Try again</button></div></main>;
  }

  const initials = (profile.fullName || profile.username).slice(0, 2).toUpperCase();
  const avatarSrc = previewUrl || `/api/users/${profile.id}/avatar?v=${version}`;

  return (
    <>
      <main className="page-content page-narrow has-footer">
        <div className="dashboard-main">
          <header className="page-heading">
            <div><h1>Your profile</h1><p>Choose what people see when they connect with you.</p></div>
          </header>

          <form className="surface-card" onSubmit={saveProfile}>
            <div className="avatar-upload">
              <span className="avatar">{hasPicture || previewUrl ? <img src={avatarSrc} alt="Your profile preview" onError={() => { if (!previewUrl) setHasPicture(false); }} /> : initials}</span>
              <div>
                <label className="button-secondary"><Upload aria-hidden="true" />Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload profile photo" onChange={(event) => void uploadPicture(event.target.files?.[0])} /></label>
                <p className="helper-text">JPEG, PNG or WebP · up to 2 MB</p>
              </div>
              {hasPicture && <button className="icon-button" type="button" onClick={() => void removePicture()} aria-label="Remove profile picture"><X /></button>}
            </div>
            <label className="field">Display name<input className="form-input" maxLength={80} value={profile.fullName ?? ''} onChange={(event) => setProfile({ ...profile, fullName: event.target.value })} /></label>
            <label className="field">Username<input className="form-input" value={`@${profile.username}`} disabled aria-label="Username (cannot be changed)" /></label>
            <label className="field">About you<textarea maxLength={160} placeholder="A little about yourself (optional)" value={profile.bio ?? ''} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} /></label>
            <button className="button-primary" type="submit"><Check aria-hidden="true" />Save changes</button>
            {message && <p className={message.startsWith('Could not') || message.startsWith('Choose') ? 'form-error' : 'form-success'} role="status">{message}</p>}
          </form>

          <h2 className="section-title">Account security</h2>
          <section className="surface-card">
            <h2><LockKeyhole aria-hidden="true" size={17} /> Change password</h2>
            <p>Changing your password will sign you out of all active sessions.</p>
            <form onSubmit={changePassword}>
              <label className="field">Current password<input className="form-input" type="password" autoComplete="current-password" maxLength={128} value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} required /></label>
              <label className="field">New password<input className="form-input" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} required /></label>
              <button className="button-secondary" type="submit">Update password</button>
              {passwordMessage && <p className="form-error" role="alert">{passwordMessage}</p>}
            </form>
          </section>

          <h2 className="section-title">Danger zone</h2>
          <section className="surface-card danger-card">
            <h2><TriangleAlert aria-hidden="true" size={17} /> Delete account</h2>
            <p>Your account will be deactivated right away. You have 14 days to cancel before personal account data is permanently deleted.</p>
            <button className="button-danger" type="button" onClick={() => setDeletionDialog(true)}><Trash2 aria-hidden="true" />Request account deletion</button>
          </section>
          <div className="privacy-note"><strong><Shield aria-hidden="true" /> You’re in control</strong><p>Review your <Link href="/settings/privacy">privacy settings</Link> at any time.</p></div>
        </div>

        <footer className="dashboard-footer">
          <LogoutButton className="button-danger" label="Log out" />
        </footer>
      </main>

      {deletionDialog && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeletionDialog(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title">
            <div className="dialog-header"><div><h2 id="delete-title">Request account deletion?</h2><p>This action starts a 14-day waiting period.</p></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => setDeletionDialog(false)}><X /></button></div>
            <p>Your account will be deactivated and all sessions signed out immediately. You can cancel within 14 days; after that, your personal account records and avatar are permanently deleted.</p>
            <form onSubmit={requestAccountDeletion}>
              <label className="field">Confirm with your password<input className="form-input" type="password" autoComplete="current-password" maxLength={128} required value={currentPassword} onChange={(event) => { setCurrentPassword(event.target.value); setDeletionMessage(''); }} /></label>
              {deletionMessage && <p className="form-error" role="alert">{deletionMessage}</p>}
              <div className="dialog-actions"><button className="button-secondary" type="button" onClick={() => setDeletionDialog(false)}>Keep my account</button><button className="button-danger" type="submit" disabled={requestingDeletion}>{requestingDeletion ? 'Requesting…' : 'Confirm deletion'}</button></div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
