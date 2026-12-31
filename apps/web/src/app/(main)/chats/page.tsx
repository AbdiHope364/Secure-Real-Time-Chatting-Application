import Link from 'next/link';
import { MessageCircle, Search, ShieldCheck } from 'lucide-react';

export default function ChatsPage() {
  return (
    <main className="empty-chat" aria-labelledby="select-conversation">
      <div className="empty-chat-mark" aria-hidden="true"><MessageCircle /></div>
      <h1 id="select-conversation">Your space for good conversations</h1>
      <p>Choose a chat from your list, or find someone new to start a private conversation.</p>
      <Link className="button-primary empty-chat-cta" href="/search">
        <Search aria-hidden="true" /> Find people
      </Link>
      <p className="empty-chat-trust">
        <ShieldCheck aria-hidden="true" size={15} /> Private by design, transparent by choice
      </p>
    </main>
  );
}
