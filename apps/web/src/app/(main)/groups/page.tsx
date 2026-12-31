'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AlertCircle, Plus, UsersRound } from 'lucide-react';
import { getConversations, type Conversation } from '../../../lib/api';

export default function GroupsPage() {
  const [groups, setGroups] = useState<Conversation[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getConversations()
      .then((conversations) => {
        if (active) setGroups(conversations.filter((conversation) => conversation.group));
      })
      .catch(() => {
        if (active) setError('Could not load your groups. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <main className="page-content page-narrow">
      <header className="page-heading">
        <div><h1>Your groups</h1><p>Small spaces for the conversations you share.</p></div>
        <Link className="button-primary" href="/groups/new"><Plus aria-hidden="true" />New group</Link>
      </header>
      <section className="surface-card" aria-label="Groups">
        {loading && <p role="status">Loading your groups…</p>}
        {!loading && error && <div className="empty-state" role="alert"><span className="empty-state-icon"><AlertCircle /></span><h2>Groups unavailable</h2><p>{error}</p></div>}
        {!loading && !error && groups.length > 0 && (
          <ul className="group-list">
            {groups.map((group) => (
              <li key={group.id}>
                <Link className="group-link" href={`/groups/${group.id}`}>
                  <span className="avatar group-avatar" aria-hidden="true">{group.name.slice(0, 2).toUpperCase()}</span>
                  <span className="group-copy"><strong>{group.name}</strong><span>{group.preview}</span></span>
                  <span className="group-members"><UsersRound aria-hidden="true" />{group.memberCount}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!loading && !error && groups.length === 0 && (
          <div className="empty-state"><span className="empty-state-icon"><UsersRound /></span><h2>No groups yet</h2><p>Create a group to bring a few people into one private conversation.</p><Link className="button-primary" href="/groups/new">Create a group</Link></div>
        )}
      </section>
    </main>
  );
}
