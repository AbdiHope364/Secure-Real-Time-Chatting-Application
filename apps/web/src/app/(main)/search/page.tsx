'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AlertCircle, Search, ShieldCheck, UserRoundSearch } from 'lucide-react';
import { apiFetch, startConversation } from '../../../lib/api';

type FoundUser = { id: string; username: string; fullName?: string };

export default function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<FoundUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [startingId, setStartingId] = useState('');

  async function search(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = query.trim();
    setUsers([]);
    setSearched(true);
    setError('');
    if (text.length < 3) {
      setError('Enter at least 3 characters to search.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`/api/users/search?q=${encodeURIComponent(text)}`, { credentials: 'include' });
      if (!response.ok) {
        setError(response.status === 429 ? 'Too many searches. Please wait a minute and try again.' : 'Search failed. Please try again.');
        return;
      }
      setUsers(await response.json() as FoundUser[]);
    } catch {
      setError('We couldn’t complete your search. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  async function messageUser(userId: string) {
    if (startingId) return;
    setStartingId(userId);
    try {
      const conversation = await startConversation(userId);
      router.push(`/chats/${encodeURIComponent(conversation.id)}`);
    } catch {
      setError('Could not start this conversation. Please try again.');
    } finally {
      setStartingId('');
    }
  }

  return (
    <>
      <main className="page-content page-narrow">
        <header className="page-heading">
          <div>          <h1>Find people</h1><p>Search by name or username. We’ll never reveal someone’s email.</p></div>
        </header>
        <form className="search-form" onSubmit={search}>
          <label className="conversation-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Search by name or username</span>
            <input type="search" maxLength={50} placeholder="Name or username" value={query} onChange={(event) => { setQuery(event.target.value); setError(''); }} />
          </label>
          <button className="button-primary" type="submit" disabled={loading}><Search aria-hidden="true" />{loading ? 'Searching…' : 'Search'}</button>
        </form>

        <section className="surface-card" aria-label="Search results">
          {loading && <div className="empty-state" role="status"><span className="empty-state-icon"><Search /></span><h2>Searching securely…</h2><p>Looking for matching profiles.</p></div>}
          {!loading && error && (
            <div className="empty-state" role="alert">
              <span className="empty-state-icon"><AlertCircle /></span><h2>We couldn’t search right now</h2><p>{error}</p>
              {query.trim().length >= 3 && <button className="button-secondary" type="button" onClick={() => void search()}>Try again</button>}
            </div>
          )}
          {!loading && !error && !users.length && (
            <div className="empty-state">
              <span className="empty-state-icon"><UserRoundSearch /></span>
              <h2>{searched ? 'No people found' : 'Find someone to talk to'}</h2>
              <p>{searched ? 'Try another name or an exact username.' : 'Search by name or username to start a new conversation.'}</p>
            </div>
          )}
          {!loading && !error && users.length > 0 && (
            <ul className="user-result-list">
              {users.map((user, index) => {
                return (
                  <li className="user-result" key={user.id}>
                    <span className={`avatar ${index % 2 ? 'avatar-lilac' : ''}`} aria-hidden="true"><img src={`/api/users/${encodeURIComponent(user.id)}/avatar`} alt="" onError={(event) => { event.currentTarget.remove(); }} />{(user.fullName || user.username).slice(0, 1).toUpperCase()}</span>
                    <div className="user-result-main"><strong>{user.fullName || user.username}</strong><span>@{user.username}</span></div>
                    <div className="user-result-actions">
                      <button className="button-primary" type="button" disabled={!!startingId} onClick={() => void messageUser(user.id)}>{startingId === user.id ? 'Opening…' : 'Message'}</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <div className="privacy-note"><strong><ShieldCheck aria-hidden="true" /> Search with care</strong><p>Only public profile names and usernames appear here. Your email stays private.</p></div>
      </main>
    </>
  );
}
