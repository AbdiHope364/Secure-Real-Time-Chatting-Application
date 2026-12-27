'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useAuthSession } from '../../../components/auth-session-provider';
import { apiFetch } from '../../../lib/api';

type LoginForm = {
  identifier: string;
  password: string;
};

export default function LoginPage() {
  const router = useRouter();
  const { refreshSession } = useAuthSession();
  const [form, setForm] = useState<LoginForm>({ identifier: '', password: '' });
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const identifier = form.identifier.trim();
    const isEmail = identifier.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    const isUsername = /^[A-Za-z0-9_]{3,32}$/.test(identifier);
    if ((!isEmail && !isUsername) || form.password.length < 1 || form.password.length > 128) {
      setMessage('Enter your email address or username and password.');
      return;
    }

    setMessage('');
    setSubmitting(true);
    try {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password: form.password }),
      });

      if (response.status === 200) {
        const session = await refreshSession();
        if (session) {
          router.replace('/profile');
          return;
        }
        setMessage('We could not verify your session. Please try again.');
      } else if (response.status === 401) {
        setMessage('Invalid email, username, or password.');
      } else if (response.status === 403) {
        setMessage('Your sign-in request was not accepted. Please try again.');
      } else if (response.status === 429) {
        setMessage('Too many sign-in attempts. Please try again later.');
      } else {
        setMessage('We could not sign you in. Please try again later.');
      }
    } catch {
      setMessage('We could not sign you in. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Sign in to SecureChat</h1>

      <form className="space-y-4" onSubmit={submit} noValidate>
        <label className="block">
          Email or username
          <input
            className="block w-full rounded border p-2"
            type="text"
            autoComplete="username"
            maxLength={254}
            required
            value={form.identifier}
            onChange={(event) => {
              setForm((current) => ({ ...current, identifier: event.target.value }));
              setMessage('');
            }}
          />
        </label>

        <label className="block">
          Password
          <input
            className="block w-full rounded border p-2"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            required
            value={form.password}
            onChange={(event) => {
              setForm((current) => ({ ...current, password: event.target.value }));
              setMessage('');
            }}
          />
        </label>

        <button className="rounded border px-4 py-2 disabled:opacity-50" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
        {message && <p role="alert">{message}</p>}
      </form>

      <p>
        Need an account? <Link className="underline" href="/register">Register</Link>
      </p>
      <p>
        Forgot your password? <Link className="underline" href="/forgot-password">Reset it</Link>
      </p>
    </main>
  );
}
