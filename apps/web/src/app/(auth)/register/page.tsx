'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';

type RegistrationNotice = {
  version: string;
  summary: string;
};

type RegistrationForm = {
  fullName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptedDataCollectionNotice: boolean;
};

type FieldErrors = Partial<Record<keyof RegistrationForm, string>>;

const initialForm: RegistrationForm = {
  fullName: '',
  username: '',
  email: '',
  password: '',
  confirmPassword: '',
  acceptedDataCollectionNotice: false,
};

function validate(form: RegistrationForm): FieldErrors {
  const errors: FieldErrors = {};
  const fullName = form.fullName.trim();
  const username = form.username.trim();
  const email = form.email.trim();

  if (fullName.length < 1 || fullName.length > 80) {
    errors.fullName = 'Enter a full name between 1 and 80 characters.';
  }
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
    errors.username = 'Use 3–32 letters, numbers, or underscores.';
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address of up to 254 characters.';
  }
  if (form.password.length < 12 || form.password.length > 128) {
    errors.password = 'Use a password between 12 and 128 characters.';
  }
  if (form.password !== form.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  if (!form.acceptedDataCollectionNotice) {
    errors.acceptedDataCollectionNotice = 'You must acknowledge the data collection notice.';
  }

  return errors;
}

export default function RegisterPage() {
  const [form, setForm] = useState<RegistrationForm>(initialForm);
  const [notice, setNotice] = useState<RegistrationNotice | null>(null);
  const [noticeError, setNoticeError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);

  useEffect(() => {
    let active = true;

    apiFetch('/api/auth/registration-notice')
      .then(async (response) => {
        if (!response.ok) throw new Error('notice request failed');
        return (await response.json()) as RegistrationNotice;
      })
      .then((data) => {
        if (active) setNotice(data);
      })
      .catch(() => {
        if (active) setNoticeError('We could not load the registration notice. Please try again later.');
      });

    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof RegistrationForm>(key: K, value: RegistrationForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!notice || submitting) return;

    const errors = validate(form);
    setFieldErrors(errors);
    setMessage('');
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const response = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          password: form.password,
          acceptedDataCollectionNotice: true,
        }),
      });

      if (response.status === 201) {
        setRegistered(true);
        return;
      }
      if (response.status === 400) {
        setMessage('Please review the registration details and try again.');
      } else if (response.status === 409) {
        setMessage('That username or email is unavailable. Please choose different details.');
      } else if (response.status === 429) {
        setMessage('Too many registration attempts. Please try again later.');
      } else {
        setMessage('We could not create your account. Please try again later.');
      }
    } catch {
      setMessage('We could not create your account. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  if (registered) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Registration complete</h1>
        <p>Your account has been created. Please log in to start a session.</p>
        <Link className="inline-block rounded border px-4 py-2" href="/login">
          Go to login
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Create your SecureChat account</h1>

      {notice ? (
        <section aria-labelledby="data-collection-notice" className="rounded border p-4">
          <h2 id="data-collection-notice" className="font-medium">Data collection notice</h2>
          <p className="mt-2">{notice.summary}</p>
        </section>
      ) : (
        <p role="status">{noticeError || 'Loading data collection notice…'}</p>
      )}

      <form className="space-y-4" onSubmit={submit} noValidate>
        <label className="block">
          Full name
          <input
            className="block w-full rounded border p-2"
            autoComplete="name"
            maxLength={80}
            required
            value={form.fullName}
            onChange={(event) => update('fullName', event.target.value)}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={fieldErrors.fullName ? 'full-name-error' : undefined}
          />
          {fieldErrors.fullName && <p id="full-name-error" role="alert">{fieldErrors.fullName}</p>}
        </label>

        <label className="block">
          Username
          <input
            className="block w-full rounded border p-2"
            autoComplete="username"
            maxLength={32}
            minLength={3}
            pattern="[A-Za-z0-9_]+"
            required
            value={form.username}
            onChange={(event) => update('username', event.target.value)}
            aria-invalid={Boolean(fieldErrors.username)}
            aria-describedby={fieldErrors.username ? 'username-error' : undefined}
          />
          {fieldErrors.username && <p id="username-error" role="alert">{fieldErrors.username}</p>}
        </label>

        <label className="block">
          Email
          <input
            className="block w-full rounded border p-2"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={form.email}
            onChange={(event) => update('email', event.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'email-error' : undefined}
          />
          {fieldErrors.email && <p id="email-error" role="alert">{fieldErrors.email}</p>}
        </label>

        <label className="block">
          Password
          <input
            className="block w-full rounded border p-2"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={form.password}
            onChange={(event) => update('password', event.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'password-error' : undefined}
          />
          {fieldErrors.password && <p id="password-error" role="alert">{fieldErrors.password}</p>}
        </label>

        <label className="block">
          Confirm password
          <input
            className="block w-full rounded border p-2"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={form.confirmPassword}
            onChange={(event) => update('confirmPassword', event.target.value)}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={fieldErrors.confirmPassword ? 'confirm-password-error' : undefined}
          />
          {fieldErrors.confirmPassword && <p id="confirm-password-error" role="alert">{fieldErrors.confirmPassword}</p>}
        </label>

        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={form.acceptedDataCollectionNotice}
            onChange={(event) => update('acceptedDataCollectionNotice', event.target.checked)}
            required
            aria-invalid={Boolean(fieldErrors.acceptedDataCollectionNotice)}
            aria-describedby={fieldErrors.acceptedDataCollectionNotice ? 'notice-acknowledgement-error' : undefined}
          />
          I have read and acknowledge the data collection notice.
        </label>
        {fieldErrors.acceptedDataCollectionNotice && (
          <p id="notice-acknowledgement-error" role="alert">{fieldErrors.acceptedDataCollectionNotice}</p>
        )}

        <button className="rounded border px-4 py-2 disabled:opacity-50" type="submit" disabled={!notice || submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
        {message && <p role="alert">{message}</p>}
      </form>
    </main>
  );
}
