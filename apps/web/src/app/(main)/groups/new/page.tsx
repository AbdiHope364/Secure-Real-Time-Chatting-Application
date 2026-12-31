import Link from 'next/link';
import { UsersRound } from 'lucide-react';

export default function NewGroupPage() {
  return <main className="page-content page-narrow"><section className="surface-card empty-state"><span className="empty-state-icon"><UsersRound /></span><h1>Group conversations are not available yet</h1><p>Start a private conversation with a registered user while group chat support is being built.</p><Link className="button-primary" href="/search">Find people</Link></section></main>;
}
