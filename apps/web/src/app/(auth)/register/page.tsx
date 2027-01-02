'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import {
  AlertCircle,
  Check,
  Shield,
  Eye,
  EyeOff,
  ArrowRight,
  User,
  AtSign,
  Mail,
  Lock,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';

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
  if (form.password.length < 8 || form.password.length > 128) {
    errors.password = 'Use a password between 8 and 128 characters.';
  }
  if (form.password !== form.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  if (!form.acceptedDataCollectionNotice) {
    errors.acceptedDataCollectionNotice =
      'You must acknowledge the data collection notice.';
  }

  return errors;
}

const inputBase =
  'w-full min-w-0 h-12 pl-11 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition';

const inputWithToggle =
  'w-full min-w-0 h-12 pl-11 pr-12 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition';

const iconCls =
  'pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400';

const labelCls = 'block text-xs font-bold text-slate-700';

export default function RegisterPage() {
  const [form, setForm] = useState<RegistrationForm>(initialForm);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  function update<K extends keyof RegistrationForm>(
    key: K,
    value: RegistrationForm[K]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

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
      } else if (response.status === 403) {
        setMessage('New account registrations are currently closed.');
      } else if (response.status === 409) {
        setMessage(
          'That username or email is unavailable. Please choose different details.'
        );
      } else if (response.status === 429) {
        setMessage('Too many registration attempts. Please try again later.');
      } else if (response.status === 503) {
        setMessage('Registration is temporarily unavailable during platform maintenance.');
      } else {
        setMessage('We could not create your account. Please try again later.');
      }
    } catch {
      setMessage('We could not create your account. Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  /* ---------------- SUCCESS STATE ---------------- */
  if (registered) {
    return (
      <main className="relative min-h-dvh overflow-x-hidden flex items-start sm:items-center justify-center bg-white px-4 py-8 sm:py-10">
        <div className="pointer-events-none absolute -top-32 -left-32 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />

        <section className="relative w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 text-center shadow-xl shadow-slate-900/5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
            <Check className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
            You&apos;re all set
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Your account is ready. Sign in to start a private conversation.
          </p>
          <Link
            href="/login"
            className="mt-6 inline-flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 transition hover:from-emerald-500 hover:to-teal-500"
          >
            Go to sign in
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>
      </main>
    );
  }

  const strength =
    form.password.length === 0
      ? 0
      : Number(form.password.length >= 8) +
        Number(/[A-Z]/.test(form.password) && /[a-z]/.test(form.password)) +
        Number(/\d/.test(form.password)) +
        Number(/[^A-Za-z0-9]/.test(form.password));
  const strengthLabel = ['Add a password', 'Needs work', 'Fair', 'Good', 'Strong'][
    strength
  ];
  const strengthColors = [
    'bg-slate-200',
    'bg-rose-500',
    'bg-amber-500',
    'bg-yellow-500',
    'bg-emerald-500',
  ];

  return (
    <main className="relative min-h-dvh overflow-x-hidden flex items-start sm:items-center justify-center bg-white px-4 py-8 sm:py-10">
      {/* subtle emerald glow — clipped by overflow-x-hidden */}
      <div className="pointer-events-none absolute -top-32 -left-32 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />

      <section className="relative w-full max-w-md min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-8 shadow-xl shadow-slate-900/5">
        {/* Brand */}
        <Link
          href="/login"
          className="flex min-w-0 items-center gap-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
            <Shield className="h-6 w-6" />
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <strong className="truncate text-base font-black tracking-tight text-slate-900">
              SecureChat
            </strong>
            <span className="truncate text-[11px] text-slate-500">
              Private conversations, honestly protected.
            </span>
          </span>
        </Link>

        {/* Heading */}
        <div className="mt-8 text-center">
          <h1
            id="register-heading"
            className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900"
          >
            Create your account
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            A quieter, more thoughtful place to talk.
          </p>
        </div>

        <form
          onSubmit={submit}
          noValidate
          autoComplete="off"
          className="mt-8 space-y-4"
        >
          <div className="hidden" aria-hidden="true">
            <input type="text" name="fake-user" autoComplete="off" />
            <input type="password" name="fake-pass" autoComplete="new-password" />
          </div>

          {message && (
            <p
              className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700"
              role="alert"
            >
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{message}</span>
            </p>
          )}

          {/* Full name */}
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor="reg-fullName">
              Full name
            </label>
            <div className="relative min-w-0">
              <User className={iconCls} />
              <input
                id="reg-fullName"
                className={inputBase}
                autoComplete="off"
                maxLength={80}
                required
                value={form.fullName}
                placeholder="Your name"
                onChange={(e) => update('fullName', e.target.value)}
                aria-invalid={Boolean(fieldErrors.fullName)}
                aria-describedby={
                  fieldErrors.fullName ? 'full-name-error' : undefined
                }
              />
            </div>
            {fieldErrors.fullName && (
              <p
                id="full-name-error"
                className="text-xs text-rose-600 break-words"
                role="alert"
              >
                {fieldErrors.fullName}
              </p>
            )}
          </div>

          {/* Username */}
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor="reg-username">
              Username
            </label>
            <div className="relative min-w-0">
              <AtSign className={iconCls} />
              <input
                id="reg-username"
                className={inputBase}
                autoComplete="off"
                maxLength={32}
                minLength={3}
                pattern="[A-Za-z0-9_]+"
                required
                value={form.username}
                placeholder="Choose a username"
                onChange={(e) => update('username', e.target.value)}
                aria-invalid={Boolean(fieldErrors.username)}
                aria-describedby={
                  fieldErrors.username ? 'username-error' : undefined
                }
              />
            </div>
            {fieldErrors.username && (
              <p
                id="username-error"
                className="text-xs text-rose-600 break-words"
                role="alert"
              >
                {fieldErrors.username}
              </p>
            )}
          </div>

          {/* Email */}
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor="reg-email">
              Email
            </label>
            <div className="relative min-w-0">
              <Mail className={iconCls} />
              <input
                id="reg-email"
                className={inputBase}
                type="email"
                autoComplete="off"
                maxLength={254}
                required
                value={form.email}
                placeholder="you@example.com"
                onChange={(e) => update('email', e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? 'email-error' : undefined
                }
              />
            </div>
            {fieldErrors.email && (
              <p
                id="email-error"
                className="text-xs text-rose-600 break-words"
                role="alert"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          {/* Password */}
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor="reg-password">
              Password
            </label>
            <div className="relative min-w-0">
              <Lock className={iconCls} />
              <input
                id="reg-password"
                className={inputWithToggle}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={form.password}
                placeholder="At least 8 characters"
                onChange={(e) => update('password', e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={
                  fieldErrors.password ? 'password-error' : 'password-strength'
                }
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-slate-400 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            <div className="flex gap-1.5" aria-hidden="true">
              {[1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    strength >= level ? strengthColors[strength] : 'bg-slate-200'
                  }`}
                />
              ))}
            </div>
            <span
              className="block text-[11px] text-slate-500"
              id="password-strength"
            >
              Password strength: {strengthLabel}
            </span>
            {fieldErrors.password && (
              <p
                id="password-error"
                className="text-xs text-rose-600 break-words"
                role="alert"
              >
                {fieldErrors.password}
              </p>
            )}
          </div>

          {/* Confirm password */}
          <div className="space-y-1.5">
            <label className={labelCls} htmlFor="reg-confirmPassword">
              Confirm password
            </label>
            <div className="relative min-w-0">
              <Lock className={iconCls} />
              <input
                id="reg-confirmPassword"
                className={inputWithToggle}
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={form.confirmPassword}
                placeholder="Enter your password again"
                onChange={(e) => update('confirmPassword', e.target.value)}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={
                  fieldErrors.confirmPassword
                    ? 'confirm-password-error'
                    : undefined
                }
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-slate-400 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {fieldErrors.confirmPassword && (
              <p
                id="confirm-password-error"
                className="text-xs text-rose-600 break-words"
                role="alert"
              >
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>

          {/* Acknowledgement */}
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 cursor-pointer transition hover:border-slate-300">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded accent-emerald-600"
              checked={form.acceptedDataCollectionNotice}
              onChange={(e) =>
                update('acceptedDataCollectionNotice', e.target.checked)
              }
              required
              aria-invalid={Boolean(fieldErrors.acceptedDataCollectionNotice)}
              aria-describedby={
                fieldErrors.acceptedDataCollectionNotice
                  ? 'notice-acknowledgement-error'
                  : undefined
              }
            />
            <span className="min-w-0 text-[11px] leading-relaxed text-slate-600 break-words">
              I have read and acknowledge the{' '}
              <Link
                href="/privacy-policy"
                className="font-bold text-emerald-600 underline"
              >
                data collection notice
              </Link>
              .
            </span>
          </label>
          {fieldErrors.acceptedDataCollectionNotice && (
            <p
              id="notice-acknowledgement-error"
              className="text-xs text-rose-600 break-words"
              role="alert"
            >
              {fieldErrors.acceptedDataCollectionNotice}
            </p>
          )}

          <button
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 transition hover:from-emerald-500 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
            type="submit"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                Creating account…
              </>
            ) : (
              <>
                Create account
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-500">
          Already have an account?{' '}
          <Link
            href="/login"
            className="font-bold text-emerald-600 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}