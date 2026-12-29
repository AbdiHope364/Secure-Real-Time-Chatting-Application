'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Search, UsersRound, X } from 'lucide-react';

const contacts = [
  { username: 'maya-chen', name: 'Maya Chen', initials: 'MC' },
  { username: 'leo-martin', name: 'Leo Martin', initials: 'LM' },
  { username: 'sara-kim', name: 'Sara Kim', initials: 'SK' },
  { username: 'amina-yusuf', name: 'Amina Yusuf', initials: 'AY' },
];

export default function NewGroupPage() {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [created, setCreated] = useState(false);

  const visibleContacts = contacts.filter((contact) =>
    `${contact.name} ${contact.username}`.toLowerCase().includes(query.toLowerCase()),
  );

  function toggleMember(username: string) {
    setSelected((current) => current.includes(username)
      ? current.filter((value) => value !== username)
      : [...current, username]);
  }

  function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() && selected.length) setCreated(true);
  }

  return (
    <main className="page-content page-narrow">
      <Link className="text-button" href="/groups"><ArrowLeft aria-hidden="true" /> All groups</Link>
      <header className="page-heading group-page-heading"><div><h1>Create a group</h1><p>Choose a name and invite people to join.</p></div></header>
      {created ? (
        <section className="surface-card empty-state" role="status">
          <span className="empty-state-icon"><Check /></span><h2>Group draft is ready</h2>
          <p>“{name.trim()}” with {selected.length} {selected.length === 1 ? 'member' : 'members'} is ready to review.</p>
          <Link className="button-primary" href="/groups">Back to groups</Link>
        </section>
      ) : (
        <form onSubmit={createGroup}>
          <section className="surface-card">
            <label className="field">Group name<input className="form-input" maxLength={60} placeholder="e.g. Weekend plans" value={name} onChange={(event) => setName(event.target.value)} required /></label>
            <h2 className="section-title">Add members <span className="selection-count">{selected.length} selected</span></h2>
            {selected.length > 0 && (
              <div className="selected-chips" aria-label="Selected members">
                {selected.map((username) => {
                  const person = contacts.find((contact) => contact.username === username);
                  if (!person) return null;
                  return <button className="member-chip" type="button" key={username} onClick={() => toggleMember(username)} aria-label={`Remove ${person.name}`}><span className="avatar">{person.initials}</span>{person.name}<X aria-hidden="true" /></button>;
                })}
              </div>
            )}
            <label className="conversation-search group-search"><Search aria-hidden="true" /><span className="sr-only">Search people to add</span><input type="search" placeholder="Search people" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <ul className="member-picker">
              {visibleContacts.map((person, index) => {
                const checked = selected.includes(person.username);
                return (
                  <li key={person.username}>
                    <label className="member-pick-row">
                      <span className={`avatar ${index % 2 ? 'avatar-lilac' : ''}`}>{person.initials}</span>
                      <span className="member-row-copy"><strong>{person.name}</strong><span>@{person.username}</span></span>
                      <input type="checkbox" checked={checked} onChange={() => toggleMember(person.username)} aria-label={`Add ${person.name}`} />
                    </label>
                  </li>
                );
              })}
              {!visibleContacts.length && <li className="empty-picker">No people match this search.</li>}
            </ul>
          </section>
          <div className="group-form-footer"><span><UsersRound aria-hidden="true" /> {selected.length} members selected</span><button className="button-primary" type="submit" disabled={!name.trim() || !selected.length}>Create group</button></div>
          <p className="preview-disclaimer">This interface is a design preview; group creation is not connected to a server endpoint yet.</p>
        </form>
      )}
    </main>
  );
}
