'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthSession } from '../../components/auth-session-provider';

function LogoutButton() {
  const router = useRouter();
  const { logout } = useAuthSession();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    router.replace('/login');
  }

  return (
    <button className="rounded border px-3 py-1 disabled:opacity-50" type="button" onClick={handleLogout} disabled={loggingOut}>
      {loggingOut ? 'Signing out…' : 'Sign out'}
    </button>
  );
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { session, loading } = useAuthSession();

  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, router, session]);

  if (loading) return <p className="p-6" role="status">Checking your session…</p>;
  if (!session) return null;

  return (
    <>
      <header className="flex items-center justify-end p-4">
        <LogoutButton />
      </header>
      {children}
    </>
  );
}
