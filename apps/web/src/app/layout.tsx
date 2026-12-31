import { AuthSessionProvider } from '../components/auth-session-provider';
import { RealtimeProvider } from '../components/realtime-provider';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SecureChat — Private conversations',
  description: 'Private conversations, honestly protected.',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthSessionProvider>
          <RealtimeProvider>{children}</RealtimeProvider>
        </AuthSessionProvider>
      </body>
    </html>
  );
}
