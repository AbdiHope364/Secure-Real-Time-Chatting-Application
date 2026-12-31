import Link from 'next/link';
import { UsersRound } from 'lucide-react';

export default function GroupPage() {
  return <main className="page-content page-narrow"><section className="surface-card empty-state"><span className="empty-state-icon"><UsersRound /></span><h1>Group unavailable</h1><p>This group does not exist or group conversations are not available yet.</p><Link className="button-secondary" href="/groups">Back to groups</Link></section></main>;
}
