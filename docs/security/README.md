# Security

STRIDE threat model, implemented security controls, dependency audit results, and incident response guide for **SecureChat**.

## Implemented Security Controls

- **Authentication & Sessions**
  - Password hashing with `bcryptjs` (12 rounds).
  - Separate `access` (`15m`) and `refresh` (`7d`) JWT secrets, strictly verified by `type` claim.
  - Refresh tokens stored only as SHA-256 hashes in PostgreSQL `Session` rows, rotated on every `/api/auth/refresh`, and delivered via `HttpOnly; SameSite=Lax; Path=/api/auth` cookies (`Secure` when `NODE_ENV === "production"`).
  - Frontend holds `accessToken` in memory only (no tokens stored in `localStorage`).
  - Password change revokes all active sessions atomically.
- **Authorization**
  - `requireAuth` validates Bearer JWTs on all private routes.
  - `requireRole("MODERATOR", "ADMIN")` gates `/api/reports` queue and `/api/audit`.
  - Membership checks enforced on conversation/message REST routes and Socket.IO `conversation:join` / `message:send`.
  - Sender-only checks enforced on `PATCH` / `DELETE /api/messages/:id`.
  - Bidirectional block checks prevent direct chat creation and message delivery.
- **Input Validation & Transport Hardening**
  - Zod schemas validate all REST bodies, query parameters, and Socket.IO payloads.
  - `helmet()` sets HTTP security headers on Express; `frontend/next.config.mjs` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
  - `x-powered-by` disabled on both backend and frontend.
  - `express.json({ limit: "100kb" })` rejects oversized JSON payloads with `413`.
  - Strict comma-separated `CORS_ORIGIN` allowlist applied to both Express and Socket.IO.
- **Abuse & Rate Limiting**
  - `generalApiLimiter`: 300 req / 15m per IP on `/api/*`.
  - `authLimiter`: 20 req / 15m per IP on `/register`, `/login`, `/refresh`, `/change-password`.
  - `reportLimiter`: 20 req / 15m per IP on `POST /api/reports`.
  - Socket.IO `SlidingWindowLimiter`: 20 `message:send` / 10s and 10 `typing:*` / 5s per socket, plus access-token expiry check.
- **Audit Logging**
  - Records `auth.registered`, `auth.login_succeeded`, `auth.login_failed` (SHA-256 email hash only), `auth.logout`, `auth.password_changed`, `session.revoked`, `sessions.revoke_all`, `privacy.consent_accepted`, `privacy.consent_revoked`, `privacy.data_exported`, `account.deleted`, `report.created`, `report.status_updated`.

## STRIDE Threat Model

| Category | Threat | Mitigation | Residual Risk / Next Step |
|---|---|---|---|
| **Spoofing** | Stolen or forged JWT / session replay | Separate signed access/refresh JWTs, `HttpOnly` refresh cookie, SHA-256 rotation, reuse rejected | Add MFA/2FA for privileged (`MODERATOR`/`ADMIN`) accounts. |
| **Tampering** | Editing/deleting others' messages or malformed payloads | Sender ownership check, Zod validation, `100kb` JSON cap, Prisma parameterized queries | Add server-side CSP header tailored to deployed origin. |
| **Repudiation** | Disputed moderation or security actions | `AuditLog` tracks actor, action, target, timestamp, and metadata | Export audit logs to immutable/append-only storage in prod. |
| **Information Disclosure** | XSS token theft, email leakage, stack traces | In-memory access token, `HttpOnly` refresh cookie, Helmet headers, public profiles omit email, generic `500` errors | Messages are not E2EE; deploy strictly over HTTPS/WSS. |
| **Denial of Service** | Auth brute-force, socket message spam, oversized payloads | Express & Socket.IO rate limiters, `100kb` payload limit | Move rate-limit state to Redis before running multiple API instances. |
| **Elevation of Privilege** | Regular user accessing moderation queue or audit logs | Server-side `requireRole("MODERATOR", "ADMIN")` verified in automated tests | Periodically review role assignments in DB. |

## Dependency Security Scan (`npm audit`, 2026-12-30)

### Frontend (`frontend/`)
- **Total vulnerabilities:** `0` (`info: 0`, `low: 0`, `moderate: 0`, `high: 0`, `critical: 0`)

### Backend (`backend/`)
- **Total vulnerabilities:** `4` (`info: 0`, `low: 0`, `moderate: 0`, `high: 4`, `critical: 0`)
- All 4 entries come from a single CLI/config transitive chain under `prisma@6.19.3`:
  - `deepmerge-ts <8.0.0` — stack exhaustion on recursive object graphs ([GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), `CWE-674`, high)
  - `effect <=3.22.0` — ReDoS in `Schema.TemplateLiteral` ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), `CWE-1333`, high)
  - Propagated through `@prisma/config` → `prisma`
- **Risk assessment:** These packages belong to the Prisma CLI configuration chain (`@prisma/config`), not directly exposed to untrusted HTTP user input.
- **Remediation plan:** `npm audit` reports a major-version upgrade to `prisma@8.0.1` (`isSemVerMajor: true`). Plan and test the Prisma major upgrade separately (avoiding blind breaking changes).

## Automated Security Verification

- [backend/tests/security.test.ts](../../backend/tests/security.test.ts): Helmet headers, CORS allowlist, `413` body limit, `429` HTTP rate limit, cookie parsing, Socket.IO burst throttling.
- [backend/tests/routes.test.ts](../../backend/tests/routes.test.ts): `401` auth gating on protected endpoints, `403` role gating on `/api/audit` and `GET/PATCH /api/reports`, `400` Zod validation.
- [backend/tests/integration.test.ts](../../backend/tests/integration.test.ts): live PostgreSQL + Socket.IO checks for `HttpOnly` cookies, refresh rotation/reuse rejection, blocking enforcement, non-sender edit denial, and account anonymization.
- [frontend/e2e/app.spec.ts](../../frontend/e2e/app.spec.ts): verifies zero tokens in `localStorage`, reload persistence via `HttpOnly` cookie, and `/moderation` restriction for standard users.

## Incident Response Checklist

1. **Contain:** Revoke affected sessions (`DELETE /api/sessions` or mark `revokedAt` in DB) and rotate `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` if token compromise is suspected.
2. **Assess:** Query `AuditLog` for anomalous `auth.login_failed`, `auth.password_changed`, `report.*`, or `account.deleted` events.
3. **Remediate:** Patch the vulnerable dependency/code path, deploy updated builds, and verify all automated security/integration tests pass.
4. **Notify:** Inform affected users transparently if personal data exposure occurred.
5. **Post-mortem:** Document root cause, timeline, and preventive controls in `docs/security/`.
