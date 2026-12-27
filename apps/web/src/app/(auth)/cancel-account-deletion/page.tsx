'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { apiFetch } from '../../../lib/api';

type CancellationForm = {
  email: string;
  password: string;
  confirmCancellation: boolean;
};

const initialForm: CancellationForm = {
  email: '',
  password: '',
  confirmCancellation: false,
};

function CancelAccountDeletionForm() {
  const searchParams = useSearchParams();
  const deletionRequested = searchParams.get('requested') === '1';
  const [form, setForm] = useState<CancellationForm>(initialForm);
  const [message, setMessage] = useState('');
  const [completed, setCompleted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!deletionRequested) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Cancellation unavailable</h1>
        <p>Cancellation is available immediately after an eligible account-deletion request.</p>
        <Link className="inline-block rounded border px-4 py-2" href="/login">Go to login</Link>
      </main>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const email = form.email.trim();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMessage('Enter a valid email address.');
      return;
    }
    if (form.password.length < 1 || form.password.length > 128) {
      setMessage('Enter your password.');
      return;
    }
    if (!form.confirmCancellation) {
      setMessage('Confirm that you want to cancel the deletion request.');
      return;
    }

    setMessage('');
    setSubmitting(true);
    try {
      const response = await apiFetch('/api/auth/account-deletion/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password: form.password,
          confirmCancellation: true,
        }),
      });

      if (response.status === 202) {
        setForm(initialForm);
        setCompleted(true);
        return;
      }
      if (response.status === 400) {
        setMessage('Check the cancellation details and try again.');
      } else if (response.status === 403) {
        setMessage('Your request was not accepted. Please try again.');
      } else if (response.status === 429) {
        setMessage('Too many cancellation attempts. Please try again later.');
      } else {
        setMessage('We could not process your request. Please try again later.');
      }
    } catch {
      setMessage('We could not process your request. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Cancellation request processed</h1>
        <p>If this pending account was eligible, its deletion request has been cancelled. Please sign in again.</p>
        <Link className="inline-block rounded border px-4 py-2" href="/login">Go to login</Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Cancel account deletion</h1>
      <p>
        You can cancel an eligible deletion request during its 14-day waiting period. This does not restore previous sessions; sign in again after cancellation.
      </p>
      {deletionRequested && <p role="status">Your deletion request was received. Your account is now deactivated.</p>}

      <form className="space-y-4" onSubmit={submit} noValidate>
        <label className="block">
          Email
          <input
            className="block w-full rounded border p-2"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            disabled={submitting}
            value={form.email}
            onChange={(event) => {
              setForm((current) => ({ ...current, email: event.target.value }));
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
            disabled={submitting}
            value={form.password}
            onChange={(event) => {
              setForm((current) => ({ ...current, password: event.target.value }));
              setMessage('');
            }}
          />
        </label>

        <label className="flex gap-2">
          <input
            type="checkbox"
            required
            disabled={submitting}
            checked={form.confirmCancellation}
            onChange={(event) => {
              setForm((current) => ({ ...current, confirmCancellation: event.target.checked }));
              setMessage('');
            }}
          />
          I confirm that I want to cancel my account deletion request.
        </label>

        <button className="rounded border px-4 py-2 disabled:opacity-50" type="submit" disabled={submitting}>
          {submitting ? 'Cancelling deletion…' : 'Cancel deletion request'}
        </button>
        {message && <p role="alert">{message}</p>}
      </form>
    </main>
  );
}

export default function CancelAccountDeletionPage() {
  return (
    <Suspense fallback={<p className="p-6" role="status">Loading…</p>}>
      <CancelAccountDeletionForm />
    </Suspense>
  );
}
