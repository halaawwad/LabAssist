import type { Messaging } from './useMessaging';

/** Personal stars from all accessible conversations. */
export function StarredMessages({ chat }: { chat: Messaging }) {
  return <details><summary>Starred messages ({chat.starredMessages.length})</summary>
    {chat.starredMessages.length ? <ul>{chat.starredMessages.map(message => <li key={message.id}>
      <button type="button" onClick={() => chat.open(message.conversationId)}>{message.body || 'Attachment'} · {new Date(message.createdAt).toLocaleString()}</button>
    </li>)}</ul> : <p>No starred messages yet.</p>}
  </details>;
}
