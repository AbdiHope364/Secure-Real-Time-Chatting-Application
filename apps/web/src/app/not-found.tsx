import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <main className="page-content page-narrow">
      <section className="surface-card empty-state">
        <span className="empty-state-icon"><Shield aria-hidden="true" /></span>
        <h1>Page not found</h1>
        <p>The page you requested does not exist or is unavailable.</p>
        <Link className="button-secondary" href="/">
          <ArrowLeft aria-hidden="true" /> Return home
        </Link>
      </section>
    </main>
  );
}
