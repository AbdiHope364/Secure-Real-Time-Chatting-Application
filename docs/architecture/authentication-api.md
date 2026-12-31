# Authentication API integration contract

Browser requests use the same public origin and the `/api` proxy route. Authentication is cookie based: clients must use `credentials: "include"` and must never read or persist session tokens in JavaScript.

## Session cookie

`POST /api/auth/login` sends the opaque session token only in the configured cookie. It is `HttpOnly`, `SameSite=Lax`, scoped to `/api`, and `Secure` in production. The server stores only its SHA-256 hash.

All state-changing cookie-authenticated requests must send an `Origin` exactly equal to `APP_ORIGIN`; browser `fetch` normally does this automatically. Do not make direct cross-origin API calls. A production proxy must set `TRUST_PROXY="1"` only when it is the single trusted proxy hop.

## Authentication endpoints

| Endpoint | Request | Success | Errors |
| --- | --- | --- | --- |
| `POST /api/auth/register` | `fullName`, `username`, `email`, `password`, `acceptedDataCollectionNotice: true` | `201 { user }` | `400`, `409`, `429` |
| `POST /api/auth/login` | `identifier` (email or username), `password` | `200 { user }` plus session cookie | generic `401`, `403`, `429` |
| `POST /api/auth/logout` | Cookie | `204`, cookie cleared | `401`, `403` |
| `GET /api/auth/session` | Cookie | `200 { session }` | `401` |
| `POST /api/auth/password/change` | Cookie, `currentPassword`, `newPassword` | `204`, all sessions revoked, cookie cleared | `400`, `401`, `403`, `429` |
| `POST /api/auth/password-reset/request` | `email` | identical `202` response for existing/nonexistent accounts | `400`, `403`, `429` |
| `POST /api/auth/password-reset/confirm` | `token`, `newPassword` | `204`, sessions revoked, cookie cleared | generic `400`, `403`, `429` |

`GET /api/auth/registration-notice` returns the registration data-collection notice.

Passwords used for registration, password changes, and password resets must be 8–128 characters. Login continues to accept the legacy `{ email, password }` request body as a compatibility alias for an email identifier.

## Session-management endpoints

| Endpoint | Success | Notes |
| --- | --- | --- |
| `GET /api/sessions` | `200 { sessions }` | Returns only caller-owned active sessions and no token/hash values. |
| `DELETE /api/sessions/:sessionId` | `204` | Requires same-origin cookie authentication. Ownership is enforced server-side. Revoking the current session also clears the cookie. |

## Existing and future modules

The existing user, privacy, avatar, and search routers are mounted by `createApp()` and every route in those routers requires `authenticate(authService)`. They use `req.auth.userId` as their only caller identity; request-body, query-string, and header user IDs do not authorize access.

| Mounted route | Authentication and mutation rules |
| --- | --- |
| `GET /api/users/me`, `PATCH /api/users/me`, `GET /api/users/:id` | Cookie authentication required. The profile update requires a valid same-origin request. |
| `GET /api/users/search?q=...` | Cookie authentication required. Search is mounted before `/:id` so `search` cannot be interpreted as a user ID. |
| `PUT /api/users/me/avatar`, `DELETE /api/users/me/avatar`, `GET /api/users/:id/avatar` | Cookie authentication required. Avatar mutations require a valid same-origin request. |
| `GET /api/privacy`, `PATCH /api/privacy` | Cookie authentication required. The privacy update requires a valid same-origin request. |

The current project has no block/contact module. The router receives a temporary empty blocked-ID source, so block enforcement and contact-based visibility need integration when those modules are implemented; they must not be inferred from client input.

Socket.IO uses the same `AuthService.validateSession` logic for the configured
session-cookie token at handshake and validates the configured `APP_ORIGIN`.
Sensitive incoming events revalidate the session by ID; conversation room
joins and message/receipt/typing events check current membership. Session
revocation disconnects associated sockets, and each socket is disconnected at
session expiry. See the [realtime chat contract](./realtime-chat.md) for event
payloads, conversation APIs, and reconnect behavior.

## Reset delivery

Password-reset delivery uses Gmail SMTP over TLS (`smtp.gmail.com:465`) when `GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD`, and `GMAIL_FROM_ADDRESS` are configured. The SMTP user and sender address must match after normalization. The reset link is built from `PASSWORD_RESET_URL` and the raw token only at delivery time; it must never be logged or stored. If SMTP delivery fails, the API retries token consumption three times; an unconfirmed invalidation emits a security-critical operational log while retaining the generic reset-request response. SMTP acceptance is not proof of inbox delivery, and a durable queued-delivery state machine would be required for stronger end-to-end delivery guarantees. In production, Gmail settings and an HTTPS reset URL are required at startup.

## Account deletion

`POST /api/auth/account-deletion/request` requires an authenticated same-origin request and the current password. It immediately deactivates the account, revokes all sessions, consumes reset tokens, clears the browser cookie, and sends a best-effort confirmation email after the transaction commits. The account remains pending for 14 days.

`POST /api/auth/account-deletion/cancel` is a cancellation-only same-origin credential flow (`email`, `password`, `confirmCancellation: true`). It creates no session; a normal login is required after a successful cancellation. A best-effort cancellation email is sent only after reactivation commits. Pending accounts cannot log in, use reset tokens, receive new reset tokens, or use protected routes.

`pnpm --filter @securechat/api run finalize-account-deletions` is intended for a deployment-managed scheduled job. It should run at least hourly and be supplied the same environment configuration as the API. It claims due accounts in PostgreSQL with a unique fencing value, deletes personal account records and avatars, releases email addresses, and reserves normalized usernames for 90 days. It is idempotent across retries but does not implement message anonymization, report retention, or audit retention because those data models are not present.
