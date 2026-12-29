import Link from 'next/link';
import { Plus, UsersRound } from 'lucide-react';

const groups = [
  { id: 'security-team', name: 'Security team', initials: 'ST', members: 8, preview: 'Amina: I added the review notes.', color: 'group-avatar' },
];

export default function GroupsPage() {
  return (
    <main className="page-content page-narrow">
      <header className="page-heading">
        <div><h1>Your groups</h1><p>Small spaces for the conversations you share.</p></div>
        <Link className="button-primary" href="/groups/new"><Plus aria-hidden="true" />New group</Link>
      </header>
      <section className="surface-card" aria-label="Groups">
        {groups.length ? (
          <ul className="group-list">
            {groups.map((group) => (
              <li key={group.id}>
                <Link className="group-link" href={`/groups/${group.id}`}>
                  <span className={`avatar ${group.color}`} aria-hidden="true">{group.initials}</span>
                  <span className="group-copy"><strong>{group.name}</strong><span>{group.preview}</span></span>
                  <span className="group-members"><UsersRound aria-hidden="true" />{group.members}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state"><span className="empty-state-icon"><UsersRound /></span><h2>No groups yet</h2><p>Create a group to bring a few people into one private conversation.</p><Link className="button-primary" href="/groups/new">Create a group</Link></div>
        )}
      </section>
    </main>
  );
}
