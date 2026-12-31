'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, MoreHorizontal, Shield, UserPlus, UsersRound, X } from 'lucide-react';
import { useAuthSession } from '../../../../components/auth-session-provider';
import { SOCKET_EVENTS, useRealtime } from '../../../../components/realtime-provider';
import {
  addGroupMember,
  getConversationDetails,
  leaveGroup,
  removeGroupMember,
  searchUsers,
  setGroupMemberRole,
  type ConversationDetails,
  type FoundUser,
} from '../../../../lib/api';

export default function GroupSettingsPage() {
  const params = useParams<{ groupId: string }>();
  const router = useRouter();
  const { session } = useAuthSession();
  const { socket } = useRealtime();
  const conversationId = params.groupId;
  const [conversation, setConversation] = useState<ConversationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [savingMember, setSavingMember] = useState('');
  const [left, setLeft] = useState(false);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getConversationDetails(conversationId)
      .then((result) => {
        if (result.type !== 'GROUP') throw new Error('Not a group');
        if (active) {
          setConversation(result);
          setError('');
        }
      })
      .catch(() => {
        if (active) setError('Could not load this group or you no longer have access.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [conversationId, reloadKey]);

  useEffect(() => {
    if (!socket) return;
    const onConversationUpdated = (event: { conversationId: string; removed: boolean }) => {
      if (event.conversationId !== conversationId) return;
      if (event.removed) {
        setRemoved(true);
        setLeft(true);
      } else {
        setReloadKey((value) => value + 1);
      }
    };
    socket.on(SOCKET_EVENTS.CONVERSATION_UPDATED, onConversationUpdated);
    return () => {
      socket.off(SOCKET_EVENTS.CONVERSATION_UPDATED, onConversationUpdated);
    };
  }, [conversationId, socket]);

  const currentMember = conversation?.members.find((member) => member.userId === session?.userId);
  const isAdmin = currentMember?.role === 'ADMIN';

  async function searchPeople() {
    if (query.trim().length < 3) {
      setError('Enter at least 3 characters to search.');
      return;
    }
    setSearching(true);
    setError('');
    try {
      const found = await searchUsers(query.trim());
      setResults(found.filter((person) => !conversation?.members.some((member) => member.userId === person.id)));
    } catch {
      setError('Could not search for people. Please try again.');
    } finally {
      setSearching(false);
    }
  }

  async function addMember(userId: string) {
    setSavingMember(userId);
    setError('');
    try {
      await addGroupMember(conversationId, userId);
      setInviteOpen(false);
      setReloadKey((value) => value + 1);
    } catch {
      setError('Could not add this person. Only group admins can add active users.');
    } finally {
      setSavingMember('');
    }
  }

  async function removeMember(userId: string) {
    setSavingMember(userId);
    setError('');
    try {
      await removeGroupMember(conversationId, userId);
      setReloadKey((value) => value + 1);
    } catch {
      setError('Could not remove this member. A group must keep at least one admin.');
    } finally {
      setSavingMember('');
    }
  }

  async function changeRole(userId: string, role: 'ADMIN' | 'MEMBER') {
    setSavingMember(userId);
    setError('');
    try {
      await setGroupMemberRole(conversationId, userId, role);
      setReloadKey((value) => value + 1);
    } catch {
      setError('Could not update this member’s role. A group must keep at least one admin.');
    } finally {
      setSavingMember('');
    }
  }

  async function exitGroup() {
    setError('');
    try {
      await leaveGroup(conversationId);
      setLeft(true);
    } catch {
      setError('Could not leave the group. Assign another admin before leaving.');
    }
  }

  if (left) {
    return <main className="page-content page-narrow"><section className="surface-card empty-state" role="status"><span className="empty-state-icon"><UsersRound /></span><h2>{removed ? 'You’re no longer in the group' : 'You left the group'}</h2><p>You won’t receive new messages from this group.</p><Link className="button-primary" href="/groups">Back to groups</Link></section></main>;
  }

  if (loading) return <main className="page-content page-narrow"><div className="surface-card" role="status">Loading group…</div></main>;
  if (!conversation) {
    return <main className="page-content page-narrow"><section className="surface-card empty-state" role="alert"><span className="empty-state-icon"><AlertCircle /></span><h2>Group unavailable</h2><p>{error}</p><Link className="button-secondary" href="/groups">Back to groups</Link></section></main>;
  }

  return (
    <main className="page-content page-narrow">
      <Link className="text-button" href="/groups"><ArrowLeft aria-hidden="true" /> All groups</Link>
      <header className="group-detail-heading">
        <span className="avatar group-avatar group-large">{(conversation.name ?? 'Group').slice(0, 2).toUpperCase()}</span>
        <div><p className="eyebrow">Group settings</p><h1>{conversation.name ?? 'Group'}</h1><p>{conversation.members.length} members</p></div>
        <Link className="icon-button" href={`/chats/${conversationId}`} aria-label="Open group chat"><MoreHorizontal /></Link>
      </header>
      <section className="privacy-note"><strong><Shield aria-hidden="true" /> Group privacy</strong><p>Only active members can read messages. Admins can add or remove members; a group always keeps at least one admin.</p></section>
      <div className="section-heading-row">
        <h2 className="section-title">Members ({conversation.members.length})</h2>
        {isAdmin && <button className="button-secondary" type="button" onClick={() => setInviteOpen(true)}><UserPlus aria-hidden="true" />Add people</button>}
      </div>
      <section className="surface-card">
        <ul className="member-list">
          {conversation.members.map((member) => (
            <li className="member-row" key={member.userId}>
              <span className="avatar">{member.user.username.slice(0, 2).toUpperCase()}</span>
              <span className="member-row-copy"><strong>@{member.user.username}{member.userId === session?.userId ? ' (you)' : ''}</strong><span>{member.role === 'ADMIN' ? 'Group admin' : 'Member'}</span></span>
              <span className={`status-badge ${member.role === 'ADMIN' ? 'success' : ''}`}>{member.role === 'ADMIN' ? 'Admin' : 'Member'}</span>
              {isAdmin && member.userId !== session?.userId && <div className="member-actions">
                <button className="button-secondary" type="button" disabled={savingMember === member.userId} onClick={() => void changeRole(member.userId, member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN')}>{member.role === 'ADMIN' ? 'Remove admin' : 'Make admin'}</button>
                <button className="icon-button" type="button" aria-label={`Remove @${member.user.username}`} disabled={savingMember === member.userId} onClick={() => void removeMember(member.userId)}><X /></button>
              </div>}
            </li>
          ))}
        </ul>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      <section className="surface-card danger-card">
        <h2>Leave group</h2><p>You won’t receive new messages from this group unless someone adds you again. If you’re the only admin, assign another admin first.</p>
        <button className="button-danger" type="button" onClick={() => void exitGroup()}>Leave group</button>
      </section>
      {inviteOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="invite-title">
            <div className="dialog-header"><div><h2 id="invite-title">Add people</h2><p>Only active users can be added.</p></div><button className="icon-button" type="button" aria-label="Close invite dialog" onClick={() => setInviteOpen(false)}><X /></button></div>
            <div className="search-form">
              <label className="conversation-search"><span className="sr-only">Search people</span><input type="search" maxLength={50} placeholder="Search people" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
              <button className="button-secondary" type="button" disabled={searching} onClick={() => void searchPeople()}>{searching ? 'Searching…' : 'Search'}</button>
            </div>
            {results.map((person) => (
              <div className="member-row" key={person.id}><span className="avatar">{person.username.slice(0, 2).toUpperCase()}</span><span className="member-row-copy"><strong>{person.fullName ?? person.username}</strong><span>@{person.username}</span></span><button className="button-secondary" type="button" disabled={savingMember === person.id} onClick={() => void addMember(person.id)}>{savingMember === person.id ? 'Adding…' : 'Add'}</button></div>
            ))}
            {results.length === 0 && <p className="preview-disclaimer">Search for someone who isn’t already in the group.</p>}
          </section>
        </div>
      )}
    </main>
  );
}
