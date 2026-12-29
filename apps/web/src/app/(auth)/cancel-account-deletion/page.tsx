'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { AlertCircle, Shield, ShieldCheck } from 'lucide-react';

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
  const [scheduledDate, setScheduledDate] = useState('');

  useEffect(() => {
    if (!deletionRequested) return;
    const date = new Date();
    date.setDate(date.getDate() + 14);
    setScheduledDate(date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }));
  }, [deletionRequested]);

  if (!deletionRequested) {
    return (
      <main className="auth-page"><section className="auth-card">
        <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
        <h1>Cancellation unavailable</h1><p className="auth-subtitle">Cancellation is available right after an eligible account-deletion request.</p>
        <Link className="button-primary" href="/login">Go to sign in</Link>
      </section></main>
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
      <main className="auth-page"><section className="auth-card">
        <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
        <span className="empty-state-icon"><ShieldCheck /></span><h1>Request cancelled</h1>
        <p className="auth-subtitle">If your account was eligible, deletion has been cancelled. Sign in again to continue.</p>
        <Link className="button-primary" href="/login">Go to sign in</Link>
      </section></main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
      <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
      <h1>Cancel account deletion</h1>
      <p className="auth-subtitle">You can cancel during the 14-day waiting period. Previous sessions will not be restored.</p>
      <div className="deletion-banner" role="status"><AlertCircle aria-hidden="true" /><span><strong>Deletion scheduled for {scheduledDate || 'in 14 days'}</strong><br />Your account is deactivated. Confirm your email and password below to cancel.</span></div>

      <form onSubmit={submit} noValidate>
        <label className="field">
          Email
          <input
            className="form-input"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            disabled={submitting}
            value={form.email}
            placeholder="you@example.com"
            onChange={(event) => {
              setForm((current) => ({ ...current, email: event.target.value }));
              setMessage('');
            }}
          />
        </label>

        <label className="field">
          Password
          <input
            className="form-input"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            required
            disabled={submitting}
            value={form.password}
            placeholder="Your password"
            onChange={(event) => {
              setForm((current) => ({ ...current, password: event.target.value }));
              setMessage('');
            }}
          />
        </label>

        <label className="checkbox-field">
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

        <button className="button-primary" type="submit" disabled={submitting}>
          {submitting ? 'Cancelling deletion…' : 'Cancel deletion request'}
        </button>
        {message && <p className="form-error" role="alert">{message}</p>}
      </form>
      </section>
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
