# Realtime chat

## Authentication and reconnects

The browser connects to Socket.IO on the same origin at `/socket.io/`. The
server accepts only the configured `APP_ORIGIN` and validates the existing
session cookie during the handshake. It revalidates the session for incoming
events, disconnects revoked or expired sessions, and uses Socket.IO's automatic
reconnection. After reconnecting, the client rejoins the active conversation
and reloads its message history.

## HTTP endpoints

All endpoints below require the session cookie. State-changing requests also
require the configured same-origin `Origin`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/conversations` | List the current user's active conversations |
| `POST` | `/api/conversations/direct` | Create or retrieve a direct conversation (`{ "userId": "..." }`) |
| `POST` | `/api/conversations/groups` | Create a group (`{ "name": "...", "memberIds": ["..."] }`) |
| `GET` | `/api/conversations/:id` | Read conversation and active member details |
| `GET` | `/api/conversations/:id/messages` | Read a bounded message page; optional `before` and `limit` query parameters |
| `POST` | `/api/conversations/groups/:id/members` | Add a member (admin only) |
| `DELETE` | `/api/conversations/groups/:id/members/:userId` | Remove a member (admin only) |
| `PATCH` | `/api/conversations/groups/:id/members/:userId/role` | Set a member's role to `ADMIN` or `MEMBER` (admin only) |
| `DELETE` | `/api/conversations/groups/:id/membership` | Leave a group |

Groups allow up to 50 active members and always retain at least one active
administrator.

## Socket.IO events

Every client event is validated. Events that support acknowledgements reply
with `{ "ok": true, "data": ... }` or `{ "ok": false, "code": "...", "error": "..." }`.

| Client event | Payload | Behavior |
| --- | --- | --- |
| `conversation:join` | `{ conversationId }` | Join only if the session user is an active member |
| `conversation:leave` | `{ conversationId }` | Leave an authorized conversation room |
| `message:send` | `{ conversationId, clientMessageId, content }` | Persist and broadcast a message; the UUID client ID makes retries idempotent |
| `message:delivered` | `{ messageId }` | Mark the current user's receipt delivered |
| `message:read` | `{ messageId }` | Mark read when the user's read-receipt setting permits it |
| `typing:start`, `typing:stop` | `{ conversationId }` | Send a short-lived typing state to active conversation peers |

The server emits `message:new`, `message:delivered`, `message:read`,
`typing:start`, `typing:stop`, `presence:update`, `conversation:updated`, and
`socket:error`. Presence respects online and last-seen privacy settings;
`CONTACTS` visibility remains hidden until a contacts feature exists.
