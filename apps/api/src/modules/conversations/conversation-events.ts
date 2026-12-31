import { EventEmitter } from "node:events";

export type ConversationChange = {
  conversationId: string;
  removedUserId?: string;
};

const conversationEvents = new EventEmitter();

export function publishConversationChange(change: ConversationChange) {
  conversationEvents.emit("changed", change);
}

export function onConversationChange(listener: (change: ConversationChange) => void) {
  conversationEvents.on("changed", listener);
  return () => conversationEvents.off("changed", listener);
}
