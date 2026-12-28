export default function ChatsPage() {
  return (
    <main className="empty-chat" aria-labelledby="select-conversation">
      <div className="empty-chat-mark" aria-hidden="true">S</div>
      <h1 id="select-conversation">Select a conversation</h1>
      <p>Choose a chat from the sidebar to see messages.</p>
    </main>
  );
}
