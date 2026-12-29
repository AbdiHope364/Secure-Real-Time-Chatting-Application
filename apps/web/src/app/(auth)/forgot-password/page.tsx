'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { ArrowLeft, Shield } from 'lucide-react';
import { apiFetch } from '../../../lib/api';

const genericSuccessMessage = 'If an account matches this email, password-reset instructions will be sent if delivery is available.';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const normalizedEmail = email.trim();
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setSuccess(false);
      setMessage('Enter a valid email address.');
      return;
    }

    setMessage('');
    setSubmitting(true);
    try {
      const response = await apiFetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });

      if (response.status === 202) {
        setSuccess(true);
        setMessage(genericSuccessMessage);
      } else if (response.status === 400) {
        setSuccess(false);
        setMessage('Enter a valid email address.');
      } else if (response.status === 403) {
        setSuccess(false);
        setMessage('Your request was not accepted. Please try again.');
      } else if (response.status === 429) {
        setSuccess(false);
        setMessage('Too many reset requests. Please try again later.');
      } else {
        setSuccess(false);
        setMessage('We could not process your request. Please try again later.');
      }
    } catch {
      setSuccess(false);
      setMessage('We could not process your request. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page"><section className="auth-card">
      <Link className="auth-brand" href="/login"><span className="brand-mark"><Shield /></span><span className="auth-brand-copy"><strong>SecureChat</strong><span>Private conversations, honestly protected.</span></span></Link>
      <h1>Reset your password</h1>
      <p className="auth-subtitle">Enter your email address and we’ll send instructions if delivery is available.</p>

      <form onSubmit={submit} noValidate>
        <label className="field">
          Email
          <input
            className="form-input"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            placeholder="Enter your email address"
            onChange={(event) => {
              setEmail(event.target.value);
              setSuccess(false);
              setMessage('');
            }}
          />
        </label>

        <button className="button-primary" type="submit" disabled={submitting}>
          {submitting ? 'Sending…' : 'Send reset instructions'}
        </button>
        {message && <p className={success ? 'form-success' : 'form-error'} role={success ? 'status' : 'alert'}>{message}</p>}
      </form>

      <p className="auth-footer"><Link href="/login"><ArrowLeft aria-hidden="true" size={14} /> Back to sign in</Link></p>
    </section></main>
  );
}
