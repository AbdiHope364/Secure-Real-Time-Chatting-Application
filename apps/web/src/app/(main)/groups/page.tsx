import Link from 'next/link';
import { UsersRound } from 'lucide-react';

export default function GroupsPage() {
  return <main className="page-content page-narrow"><header className="page-heading"><div><h1>Groups</h1><p>Group conversations are not available yet.</p></div></header><section className="surface-card empty-state"><span className="empty-state-icon"><UsersRound /></span><h2>No group conversations</h2><p>You can start a private conversation with a registered user.</p><Link className="button-primary" href="/search">Find people</Link></section></main>;
}
