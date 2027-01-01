import Link from 'next/link';
import { ArrowLeft, Shield, ShieldCheck } from 'lucide-react';

const sections = [
  {
    title: 'What we collect and why',
    text: 'Your full name, username and email identify your account. Your password is stored as a secure hash, never as readable text. Your bio and profile picture are optional. Messages and group membership are used to deliver conversations. Session, report and audit records help protect your account and enforce platform rules.',
  },
  {
    title: 'Who can see your information',
    text: 'Other users are not shown your email address. Your privacy settings control who can see your profile, online status and last-seen information. People can find you using your exact username. Moderators and administrators cannot browse private conversations, participant lists or surrounding messages.',
  },
  {
    title: 'What moderators and administrators can see and do',
    text: 'When a conversation member submits a report, authorized moderators and administrators can view only that single reported message, the report category and details, and basic account status needed to handle the report—never surrounding messages or full conversations. Every view of reported content and every moderation decision is written to an audit log without copying message text into the log. Administrators can inspect account metadata (such as username, email, role, account status, active sessions and privacy settings), change roles, revoke active sessions, remove profile pictures, suspend or unsuspend accounts, cancel pending deletions, permanently delete accounts and manage platform settings.',
  },
  {
    title: 'How messages travel',
    text: 'Your messages are protected while they travel between your device and SecureChat. SecureChat is not an end-to-end encrypted messaging service.',
  },
  {
    title: 'Keeping and deleting data',
    text: 'You may request account deletion after confirming your current password. Your account is deactivated immediately and you can cancel within 14 days by confirming your email and password; cancellation does not restore earlier sessions. After the waiting period, or when an administrator permanently deletes an account, personal account records, sessions, reset tokens and avatars are removed and the username is reserved for 90 days. Audit logs record administrative and moderation actions without storing private message text.',
  },
  {
    title: 'Your choices',
    text: 'You can edit your profile, remove your picture, change privacy settings, manage active sessions, create groups, submit reports on users or messages, and request account deletion. User blocking controls remain a design preview and are not yet connected to server-side enforcement.',
    text: 'You can edit your profile, remove your picture, change privacy settings, manage active sessions and request account deletion. Direct conversations and messages are stored by the service. Group conversations, blocking and message reporting are not currently available.',
  },
  {
    title: 'Contact and updates',
    text: 'This policy may be updated as SecureChat evolves. Material changes will be communicated in the app. [Team contact address and effective date.]',
  },
];

export default function PrivacyPolicyPage() {
  return (
    <main className="page-content page-narrow">
      <Link className="text-button policy-back" href="/chats"><ArrowLeft aria-hidden="true" /> Back to SecureChat</Link>
      <header className="policy-header">
        <span className="brand-mark" aria-hidden="true"><Shield /></span>
        <p className="eyebrow">Privacy, clearly explained</p>
        <h1>Privacy policy</h1>
        <p>We believe privacy starts with being honest about how a service works.</p>
      </header>

      <aside className="encryption-notice" aria-label="Important encryption information">
        <ShieldCheck aria-hidden="true" />
        <p><strong>Messages are protected with HTTPS in transit. SecureChat does not use end-to-end encryption.</strong><br />Messages are protected while traveling and stored on the server, though moderators and administrators cannot browse private conversations and can only view a single reported message when a participant submits a report.</p>
      </aside>

      <div className="policy-content">
        {sections.map((section, index) => (
          <section key={section.title}>
            <span className="policy-number">{String(index + 1).padStart(2, '0')}</span>
            <div><h2>{section.title}</h2><p>{section.text}</p></div>
          </section>
        ))}
      </div>
      <p className="policy-footer">Questions? Visit <Link href="/settings/privacy">your privacy settings</Link> or review our <Link href="/profile">account controls</Link>.</p>
    </main>
  );
}
