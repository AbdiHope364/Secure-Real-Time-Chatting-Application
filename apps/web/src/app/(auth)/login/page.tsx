'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  Shield,
  ShieldCheck,
  Eye,
  EyeOff,
  User,
  Lock,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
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
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void refreshSession().then((session) => {
      if (active && session) router.replace('/dashboard');
    });
    return () => { active = false; };
  }, [refreshSession, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const identifier = form.identifier.trim();
    const isEmail =
      identifier.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    const isUsername = /^[A-Za-z0-9_]{3,32}$/.test(identifier);
    if (
      (!isEmail && !isUsername) ||
      form.password.length < 1 ||
      form.password.length > 128
    ) {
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
          if (session.role === 'ADMIN') {
            router.replace('/admin');
          } else if (session.role === 'MODERATOR') {
            router.replace('/moderation');
          } else {
            router.replace('/profile');
          }
          router.replace('/dashboard');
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
          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            <Sparkles className="h-3 w-3" />
            Welcome back
          </div>
          <h1
            id="login-heading"
            className="mt-3 text-2xl sm:text-3xl font-black tracking-tight text-slate-900"
          >
            Sign in to continue
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Sign in to continue your conversations.
          </p>
        </div>

        <form
          onSubmit={submit}
          noValidate
          autoComplete="off"
          className="mt-8 space-y-5"
        >
          {/* Hidden dummy fields to deter browser autofill */}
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

          {/* Identifier */}
          <div className="space-y-1.5">
            <label
              className="block text-xs font-bold text-slate-700"
              htmlFor="login-identifier"
            >
              Email or username
            </label>
            <div className="relative min-w-0">
              <User className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-identifier"
                className="w-full min-w-0 h-12 pl-11 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                type="text"
                autoComplete="off"
                maxLength={254}
                required
                value={form.identifier}
                onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    identifier: event.target.value,
                  }));
                  setMessage('');
                }}
                placeholder="Your email or username"
              />
            </div>
          </div>

          {/* Password */}
          <div className="space-y-1.5">
            <label
              className="block text-xs font-bold text-slate-700"
              htmlFor="login-password"
            >
              Password
            </label>
            <div className="relative min-w-0">
              <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-password"
                className="w-full min-w-0 h-12 pl-11 pr-12 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={128}
                required
                value={form.password}
                placeholder="Your password"
                onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    password: event.target.value,
                  }));
                  setMessage('');
                }}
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
            <div className="flex justify-end">
              <Link
                className="text-[11px] font-bold text-emerald-600 hover:underline"
                href="/forgot-password"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          {/* Submit */}
          <button
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 transition hover:from-emerald-500 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
            type="submit"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {/* Privacy note */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <strong className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <ShieldCheck
              className="h-3.5 w-3.5 text-emerald-600"
              aria-hidden="true"
            />
            Your privacy comes first
          </strong>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
            We never show your email to other people. Your account is protected
            with secure sessions.
          </p>
        </div>

        <p className="mt-6 text-center text-sm text-slate-500">
          New to SecureChat?{' '}
          <Link
            href="/register"
            className="font-bold text-emerald-600 hover:underline"
          >
            Create an account
          </Link>
        </p>
      </section>
    </main>
  );
}
