import { ShieldAlert } from 'lucide-react';

export default function ModerationPage() {
  return <main className="page-content page-narrow"><header className="page-heading"><div><h1>Moderation</h1><p>Moderation reports are not available in this application yet.</p></div></header><section className="surface-card empty-state"><span className="empty-state-icon"><ShieldAlert /></span><h2>No moderation records</h2><p>There is no report service connected to this application.</p></section></main>;
}
