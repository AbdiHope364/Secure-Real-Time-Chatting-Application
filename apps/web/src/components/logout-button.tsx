'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { useAuthSession } from './auth-session-provider';

export function LogoutButton({
  className = 'button-secondary',
  label = 'Log out',
  iconOnly = false,
}: {
  className?: string;
  label?: string;
  iconOnly?: boolean;
}) {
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
    <button
      className={className}
      type="button"
      aria-label={label}
      title={label}
      onClick={() => void handleLogout()}
      disabled={loggingOut}
    >
      <LogOut aria-hidden="true" />
      {!iconOnly && <span>{loggingOut ? 'Logging out…' : label}</span>}
    </button>
  );
}
