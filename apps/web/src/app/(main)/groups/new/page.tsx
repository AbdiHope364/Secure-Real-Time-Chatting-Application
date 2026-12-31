'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Search, UsersRound, X } from 'lucide-react';
import { createGroup, searchUsers, type FoundUser } from '../../../../lib/api';

export default function NewGroupPage() {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundUser[]>([]);
  const [selected, setSelected] = useState<FoundUser[]>([]);
  const [createdId, setCreatedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');

  async function searchPeople() {
    const normalized = query.trim();
    if (normalized.length < 3) {
      setError('Enter at least 3 characters to search.');
      return;
    }
    setSearching(true);
    setError('');
    try {
      setResults(await searchUsers(normalized));
    } catch {
      setError('Could not search for people. Please try again.');
    } finally {
      setSearching(false);
    }
  }

  function toggleMember(person: FoundUser) {
    setSelected((current) => current.some((member) => member.id === person.id)
      ? current.filter((member) => member.id !== person.id)
      : [...current, person]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || selected.length === 0 || loading) return;
    setLoading(true);
    setError('');
    try {
      setCreatedId(await createGroup(name.trim(), selected.map((member) => member.id)));
    } catch {
      setError('Could not create the group. Check the selected members and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page-content page-narrow">
      <Link className="text-button" href="/groups"><ArrowLeft aria-hidden="true" /> All groups</Link>
      <header className="page-heading group-page-heading"><div><h1>Create a group</h1><p>Choose a name and invite people to join.</p></div></header>
      {createdId ? (
        <section className="surface-card empty-state" role="status">
          <span className="empty-state-icon"><Check /></span><h2>Group created</h2>
          <p>“{name.trim()}” is ready for your conversation.</p>
          <Link className="button-primary" href={`/chats/${createdId}`}>Open group chat</Link>
        </section>
      ) : (
        <form onSubmit={submit}>
          <section className="surface-card">
            <label className="field">Group name<input className="form-input" maxLength={60} placeholder="e.g. Weekend plans" value={name} onChange={(event) => setName(event.target.value)} required /></label>
            <h2 className="section-title">Add members <span className="selection-count">{selected.length} selected</span></h2>
            {selected.length > 0 && (
              <div className="selected-chips" aria-label="Selected members">
                {selected.map((person) => (
                  <button className="member-chip" type="button" key={person.id} onClick={() => toggleMember(person)} aria-label={`Remove ${person.username}`}>
                    <span className="avatar">{person.username.slice(0, 2).toUpperCase()}</span>@{person.username}<X aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <div className="search-form group-search">
              <label className="conversation-search">
                <Search aria-hidden="true" />
                <span className="sr-only">Search people to add</span>
                <input type="search" maxLength={50} placeholder="Search people" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
              <button className="button-secondary" type="button" disabled={searching} onClick={() => void searchPeople()}>{searching ? 'Searching…' : 'Search'}</button>
            </div>
            <ul className="member-picker">
              {results.map((person, index) => {
                const checked = selected.some((member) => member.id === person.id);
                return (
                  <li key={person.id}>
                    <label className="member-pick-row">
                      <span className={`avatar ${index % 2 ? 'avatar-lilac' : ''}`}>{person.username.slice(0, 2).toUpperCase()}</span>
                      <span className="member-row-copy"><strong>{person.fullName ?? person.username}</strong><span>@{person.username}</span></span>
                      <input type="checkbox" checked={checked} onChange={() => toggleMember(person)} aria-label={`Add ${person.username}`} />
                    </label>
                  </li>
                );
              })}
              {results.length === 0 && <li className="empty-picker">Search for people by name or username.</li>}
            </ul>
          </section>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="group-form-footer"><span><UsersRound aria-hidden="true" /> {selected.length + 1} members including you</span><button className="button-primary" type="submit" disabled={loading || !name.trim() || !selected.length}>{loading ? 'Creating…' : 'Create group'}</button></div>
        </form>
      )}
    </main>
  );
}
