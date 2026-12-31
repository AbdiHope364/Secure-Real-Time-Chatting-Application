'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { AlertCircle, Shield, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../../lib/api';

const resetTokenPattern = /^[A-Za-z0-9_-]{43}$/;

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token] = useState(() => searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [completed, setCompleted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const validToken = resetTokenPattern.test(token);

  useEffect(() => {
    if (token) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validToken || submitting) return;

    if (newPassword.length < 8 || newPassword.length > 128) {
      setMessage('Use a password between 8 and 128 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage('Passwords do not match.');
      return;
    }

    setMessage('');
    setSubmitting(true);
    try {
      const response = await apiFetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });

      if (response.status === 204) {
        setCompleted(true);
      } else if (response.status === 400) {
        setMessage('This reset link is invalid, expired, or has already been used.');
      } else if (response.status === 403) {
        setMessage('Your request was not accepted. Please try again.');
      } else if (response.status === 429) {
        setMessage('Too many reset attempts. Please try again later.');
      } else {
        setMessage('We could not reset your password. Please try again later.');
      }
    } catch {
      setMessage('We could not reset your password. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <main className="auth-page"><section className="auth-card">
        <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
        <span className="empty-state-icon"><ShieldCheck /></span><h1>Password updated</h1>
        <p className="auth-subtitle">Your password has been changed. Sign in with your new password.</p>
        <Link className="button-primary" href="/login">Go to sign in</Link>
      </section></main>
    );
  }

  return (
    <main className="auth-page"><section className="auth-card">
      <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
      <h1>Choose a new password</h1><p className="auth-subtitle">Use at least 8 characters that you haven’t used before.</p>

      {!validToken && <p className="auth-error" role="alert"><AlertCircle aria-hidden="true" />This reset link is invalid or incomplete.</p>}

      <form onSubmit={submit} noValidate>
        <label className="field">
          New password
          <input
            className="form-input"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            disabled={!validToken}
            value={newPassword}
            placeholder="At least 8 characters"
            onChange={(event) => {
              setNewPassword(event.target.value);
              setMessage('');
            }}
          />
        </label>

        <label className="field">
          Confirm new password
          <input
            className="form-input"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            disabled={!validToken}
            value={confirmPassword}
            placeholder="Enter your password again"
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setMessage('');
            }}
          />
        </label>

        <button className="button-primary" type="submit" disabled={!validToken || submitting}>
          {submitting ? 'Resetting password…' : 'Reset password'}
        </button>
        {message && <p className="form-error" role="alert">{message}</p>}
      </form>
    </section></main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="auth-page"><p role="status">Loading reset link…</p></main>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
