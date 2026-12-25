'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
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

    if (newPassword.length < 12 || newPassword.length > 128) {
      setMessage('Use a password between 12 and 128 characters.');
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
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Password reset complete</h1>
        <p>Your password has been updated. Please sign in with your new password.</p>
        <Link className="inline-block rounded border px-4 py-2" href="/login">Go to login</Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Choose a new password</h1>

      {!validToken && <p role="alert">This reset link is invalid or incomplete.</p>}

      <form className="space-y-4" onSubmit={submit} noValidate>
        <label className="block">
          New password
          <input
            className="block w-full rounded border p-2"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            disabled={!validToken}
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setMessage('');
            }}
          />
        </label>

        <label className="block">
          Confirm new password
          <input
            className="block w-full rounded border p-2"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            disabled={!validToken}
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setMessage('');
            }}
          />
        </label>

        <button className="rounded border px-4 py-2 disabled:opacity-50" type="submit" disabled={!validToken || submitting}>
          {submitting ? 'Resetting password…' : 'Reset password'}
        </button>
        {message && <p role="alert">{message}</p>}
      </form>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<p className="p-6" role="status">Loading reset link…</p>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
