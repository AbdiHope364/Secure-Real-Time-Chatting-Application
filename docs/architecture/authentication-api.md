# Authentication API integration contract

Browser requests use the same public origin and the `/api` proxy route. Authentication is cookie based: clients must use `credentials: "include"` and must never read or persist session tokens in JavaScript.

## Session cookie

`POST /api/auth/login` sends the opaque session token only in the configured cookie. It is `HttpOnly`, `SameSite=Lax`, scoped to `/api`, and `Secure` in production. The server stores only its SHA-256 hash.

All state-changing cookie-authenticated requests must send an `Origin` exactly equal to `APP_ORIGIN`; browser `fetch` normally does this automatically. Do not make direct cross-origin API calls. A production proxy must set `TRUST_PROXY="1"` only when it is the single trusted proxy hop.

## Authentication endpoints

| Endpoint | Request | Success | Errors |
| --- | --- | --- | --- |
| `POST /api/auth/register` | `fullName`, `username`, `email`, `password`, `acceptedDataCollectionNotice: true` | `201 { user }` | `400`, `409`, `429` |
| `POST /api/auth/login` | `email`, `password` | `200 { user }` plus session cookie | generic `401`, `403`, `429` |
| `POST /api/auth/logout` | Cookie | `204`, cookie cleared | `401`, `403` |
| `GET /api/auth/session` | Cookie | `200 { session }` | `401` |
| `POST /api/auth/password/change` | Cookie, `currentPassword`, `newPassword` | `204`, all sessions revoked, cookie cleared | `400`, `401`, `403`, `429` |
| `POST /api/auth/password-reset/request` | `email` | identical `202` response for existing/nonexistent accounts | `400`, `403`, `429` |
| `POST /api/auth/password-reset/confirm` | `token`, `newPassword` | `204`, sessions revoked, cookie cleared | generic `400`, `403`, `429` |

`GET /api/auth/registration-notice` returns the registration data-collection notice.

## Session-management endpoints

| Endpoint | Success | Notes |
| --- | --- | --- |
| `GET /api/sessions` | `200 { sessions }` | Returns only caller-owned active sessions and no token/hash values. |
| `DELETE /api/sessions/:sessionId` | `204` | Requires same-origin cookie authentication. Ownership is enforced server-side. Revoking the current session also clears the cookie. |

## Existing and future modules

Existing user, privacy, avatar, and search router factories are not mounted by `createApp()` today. Before mounting any protected router, apply `authenticate(authService)` centrally and use `req.auth.userId` as the only identity source. Do not use client-submitted user IDs or the old optional `req.userId` convention.

Future Socket.IO handshake authentication must call the same `AuthService.validateSession` logic on the cookie token and must re-check resource membership for every sensitive event. On session revocation, a future socket registry must disconnect sockets associated with that session.

## Reset delivery

The password-reset delivery adapter is intentionally unconfigured. The request endpoint does not claim an email was sent. A provider implementation must receive the raw token only at delivery time and must never log it.
