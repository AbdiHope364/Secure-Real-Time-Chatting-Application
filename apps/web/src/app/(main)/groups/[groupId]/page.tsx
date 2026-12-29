'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, MoreHorizontal, Shield, UserPlus, UsersRound, X } from 'lucide-react';

type Member = { name: string; username: string; initials: string; role: 'Admin' | 'Member' };

const initialMembers: Member[] = [
  { name: 'You', username: 'you', initials: 'YO', role: 'Admin' },
  { name: 'Maya Chen', username: 'maya-chen', initials: 'MC', role: 'Admin' },
  { name: 'Amina Yusuf', username: 'amina-yusuf', initials: 'AY', role: 'Member' },
  { name: 'Leo Martin', username: 'leo-martin', initials: 'LM', role: 'Member' },
];
const inviteableMembers: Member[] = [
  { name: 'Sara Kim', username: 'sara-kim', initials: 'SK', role: 'Member' },
];

export default function GroupSettingsPage() {
  const [members, setMembers] = useState(initialMembers);
  const [left, setLeft] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  function removeMember(username: string) {
    setMembers((current) => current.filter((member) => member.username !== username));
  }

  if (left) {
    return <main className="page-content page-narrow"><section className="surface-card empty-state" role="status"><span className="empty-state-icon"><UsersRound /></span><h2>You left the group</h2><p>You can return to your conversations at any time.</p><Link className="button-primary" href="/groups">Back to groups</Link></section></main>;
  }

  return (
    <main className="page-content page-narrow">
      <Link className="text-button" href="/groups"><ArrowLeft aria-hidden="true" /> All groups</Link>
      <header className="group-detail-heading">
        <span className="avatar group-avatar group-large">ST</span>
        <div><p className="eyebrow">Group settings</p><h1>Security team</h1><p>8 members · Created by Maya Chen</p></div>
        <button className="icon-button" aria-label="More group options"><MoreHorizontal /></button>
      </header>
      <section className="privacy-note"><strong><Shield aria-hidden="true" /> Group privacy</strong><p>Members can see messages sent to this group. Only admins can add or remove people.</p></section>
      <div className="section-heading-row"><h2 className="section-title">Members ({members.length})</h2><button className="button-secondary" type="button" onClick={() => setInviteOpen(true)}><UserPlus aria-hidden="true" />Add people</button></div>
      <section className="surface-card">
        <ul className="member-list">
          {members.map((member, index) => (
            <li className="member-row" key={member.username}>
              <span className={`avatar ${index % 2 ? 'avatar-lilac' : ''}`}>{member.initials}</span>
              <span className="member-row-copy"><strong>{member.name}</strong><span>@{member.username}</span></span>
              <span className={`status-badge ${member.role === 'Admin' ? 'success' : ''}`}>{member.role}</span>
              {member.role === 'Member' && <button className="icon-button" type="button" aria-label={`Remove ${member.name}`} onClick={() => removeMember(member.username)}><MoreHorizontal /></button>}
            </li>
          ))}
        </ul>
        <p className="preview-disclaimer">Member management actions are shown as a design preview and aren’t connected to a server endpoint.</p>
      </section>
      <section className="surface-card danger-card">
        <h2>Leave group</h2><p>You won’t receive new messages from this group unless someone adds you again.</p>
        <button className="button-danger" type="button" onClick={() => setLeft(true)}>Leave group</button>
      </section>
      {inviteOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="invite-title">
            <div className="dialog-header"><div><h2 id="invite-title">Add people</h2><p>Invite a person to this group.</p></div><button className="icon-button" type="button" aria-label="Close invite dialog" onClick={() => setInviteOpen(false)}><X /></button></div>
            {inviteableMembers.filter((person) => !members.some((member) => member.username === person.username)).map((person) => (
              <div className="member-row" key={person.username}><span className="avatar avatar-gold">{person.initials}</span><span className="member-row-copy"><strong>{person.name}</strong><span>@{person.username}</span></span><button className="button-secondary" type="button" onClick={() => { setMembers((current) => [...current, person]); setInviteOpen(false); }}>Add</button></div>
            ))}
            <p className="preview-disclaimer">Member management actions are shown as a design preview and aren’t connected to a server endpoint.</p>
          </section>
        </div>
      )}
    </main>
  );
}
