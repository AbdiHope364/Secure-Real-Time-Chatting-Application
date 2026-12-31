'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Flag, Search, ShieldCheck, UserRoundSearch, X } from 'lucide-react';
import { apiFetch, createDirectConversation } from '../../../lib/api';
import { submitReport, type ReportCategory } from '../../../lib/admin-api';

type FoundUser = { id: string; username: string; fullName?: string };

export default function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<FoundUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);
  const [reportUser, setReportUser] = useState<FoundUser | null>(null);
  const [reportCategory, setReportCategory] = useState<ReportCategory>('HARASSMENT');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [toast, setToast] = useState('');
  const [startingConversation, setStartingConversation] = useState('');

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
      const response = await apiFetch(`/api/users/search?q=${encodeURIComponent(text)}`);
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
    setStartingConversation(userId);
    try {
      const conversationId = await createDirectConversation(userId);
      router.push(`/chats/${conversationId}`);
    } catch {
      setToast('Could not start a conversation. Please try again.');
      window.setTimeout(() => setToast(''), 2600);
    } finally {
      setStartingConversation('');
    }
  }

  async function submitUserReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportUser || submittingReport) return;
    setSubmittingReport(true);
    try {
      await submitReport({
        targetType: 'USER',
        targetUserId: reportUser.id,
        category: reportCategory,
        details: reportDetails.trim() || undefined,
      });
      setReportUser(null);
      setReportDetails('');
      setToast(`Report submitted for @${reportUser.username}.`);
      window.setTimeout(() => setToast(''), 2800);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not submit report.');
      window.setTimeout(() => setToast(''), 2800);
    } finally {
      setSubmittingReport(false);
    }
  }

  function toggleBlock(username: string) {
    const alreadyBlocked = blockedUsers.includes(username);
    setBlockedUsers((current) => alreadyBlocked ? current.filter((name) => name !== username) : [...current, username]);
    setToast(alreadyBlocked ? `@${username} unblocked in this preview.` : `@${username} blocked in this preview.`);
    window.setTimeout(() => setToast(''), 2600);
  }

  return (
    <>
      <main className="page-content page-narrow">
        <header className="page-heading">
          <div>          <h1>Find people</h1><p>Search by name or username. We’ll never reveal someone’s email.</p></div>
        </header>
        <div className="inline-alert preview-alert"><ShieldCheck aria-hidden="true" /><span>You can start a private conversation or submit a live moderation report. Blocking remains a local preview.</span></div>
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
                const isBlocked = blockedUsers.includes(user.username);
                function toggleBlock(username: string) {
    const alreadyBlocked = blockedUsers.includes(username);
    setBlockedUsers((current) => alreadyBlocked ? current.filter((name) => name !== username) : [...current, username]);
    setToast(alreadyBlocked ? `@${username} unblocked in this preview.` : `@${username} blocked in this preview.`);
    window.setTimeout(() => setToast(''), 2600);
  }

  return (
                  <li className="user-result" key={user.id}>
                    <span className={`avatar ${index % 2 ? 'avatar-lilac' : ''}`} aria-hidden="true">{(user.fullName || user.username).slice(0, 1).toUpperCase()}</span>
                    <div className="user-result-main"><strong>{user.fullName || user.username}</strong><span>@{user.username}</span></div>
                    <div className="user-result-actions">
                      <button className="button-secondary" type="button" disabled={Boolean(startingConversation)} onClick={() => void messageUser(user.id)}>{startingConversation === user.id ? 'Opening…' : 'Message'}</button>
                      <button className="button-secondary" type="button" onClick={() => toggleBlock(user.username)}>{isBlocked ? 'Unblock' : 'Block'}</button>
                      <button className="button-secondary" type="button" aria-label={`Report @${user.username}`} onClick={() => setReportUser(user)}><Flag aria-hidden="true" /><span className="sr-only">Report</span></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <div className="privacy-note"><strong><ShieldCheck aria-hidden="true" /> Search with care</strong><p>Only public profile names and usernames appear here. Your email stays private.</p></div>
      </main>
      {reportUser && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setReportUser(null); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="report-user-title">
            <div className="dialog-header">
              <div><h2 id="report-user-title">Report @{reportUser.username}</h2><p>Our moderation team reviews every report.</p></div>
              <button className="icon-button" type="button" aria-label="Close dialog" onClick={() => setReportUser(null)}><X aria-hidden="true" /></button>
            </div>
            <form onSubmit={(event) => void submitUserReport(event)}>
              <label className="field">
                Reason
                <select
                  className="form-select"
                  value={reportCategory}
                  onChange={(event) => setReportCategory(event.target.value as ReportCategory)}
                >
                  <option value="HARASSMENT">Harassment or bullying</option>
                  <option value="SPAM">Spam</option>
                  <option value="INAPPROPRIATE_CONTENT">Inappropriate profile</option>
                  <option value="IMPERSONATION">Impersonation</option>
                  <option value="OTHER">Something else</option>
                </select>
              </label>
              <label className="field">
                Additional details (optional)
                <textarea
                  maxLength={500}
                  value={reportDetails}
                  onChange={(event) => setReportDetails(event.target.value)}
                  placeholder="Tell us a little more."
                />
              </label>
              <div className="dialog-actions">
                <button className="button-secondary" type="button" onClick={() => setReportUser(null)}>Cancel</button>
                <button className="button-primary" type="submit" disabled={submittingReport}>
                  {submittingReport ? 'Submitting…' : 'Submit report'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {toast && <div className="toast" role="status"><ShieldCheck aria-hidden="true" />{toast}</div>}
    </>
  );
}
