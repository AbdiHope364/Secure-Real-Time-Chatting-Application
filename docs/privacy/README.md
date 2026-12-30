# Privacy by Design

Privacy architecture, data minimization practices, retention rules, and user data rights implemented in **SecureChat**.

## Data Inventory & Minimization

| Entity | Fields Stored | Minimization / Protection |
|---|---|---|
| `User` | `email`, `username`, `displayName`, `passwordHash`, `role`, `isActive`, `deletedAt` | `email` never returned in public search/profile routes; `passwordHash` (bcrypt, 12 rounds) never returned by any endpoint. |
| `Session` | `refreshTokenHash`, `userAgent`, `ipAddress`, `expiresAt`, `revokedAt` | Raw refresh token is never stored in DB (SHA-256 hash only) and sent via `HttpOnly; SameSite=Lax` cookie. |
| `Message` | `conversationId`, `senderId`, `content`, `editedAt`, `deletedAt` | Access restricted strictly to conversation members; soft-delete wipes `content` to `""`. |
| `Block` | `blockerId`, `blockedId`, `createdAt` | Only visible to the blocker (`GET /api/blocks`). |
| `Report` | `reporterId`, `reportedUserId`, `messageId`, `reason`, `details`, `status` | Reporters see only their own reports (`/api/reports/mine`); full queue restricted to `MODERATOR`/`ADMIN`. |
| `AuditLog` | `actorId`, `action`, `targetType`, `targetId`, `metadata` | Passwords, JWTs, and raw refresh tokens are never logged; failed login logs store only `SHA-256(email)`. |
| `PrivacyConsent` | `userId`, `policyVersion`, `acceptedAt`, `revokedAt` | Explicit versioned consent tracking with revocation support. |

## Browser Token Storage

- **No tokens in `localStorage`**: `accessToken` is held strictly in JavaScript memory (`frontend/src/lib/auth-storage.ts`), and legacy `localStorage` keys are cleared automatically.
- **Refresh token cookie**: `securechat_refresh` is scoped to `Path=/api/auth` with `HttpOnly`, `SameSite=Lax`, and `Secure` (enabled automatically when `NODE_ENV === "production"`).

## User Data Rights

1. **Right to Access / Portability (`GET /api/privacy/export`)**
   - Returns JSON export of `profile` (without `passwordHash`), `sessions` (without `refreshTokenHash`), `consents`, `blocks`, `memberships`, and `sentMessages`.
   - Downloadable directly from `/settings` (`Export my data (JSON)`).
2. **Right to Consent Control (`GET/POST/DELETE /api/privacy/consents`)**
   - Users can accept or revoke privacy policy consent (currently version `1.0`) from `/settings`.
3. **Right to Erasure (`DELETE /api/privacy/account`)**
   - Runs in a database transaction: sets `isActive: false`, `deletedAt: now()`, replaces `email`, `username`, `displayName`, and `passwordHash` with anonymized placeholders, and revokes all active sessions.
   - Foreign keys on `AuditLog` and `Report` use `SetNull` where accountability records must remain structurally intact.
4. **Right to Terminate Sessions (`GET/DELETE /api/sessions`)**
   - Users can inspect and revoke individual active sessions or sign out all devices at once.

## Deletion & Retention Policy

- **Deleted messages:** `content` is cleared immediately on `DELETE /api/messages/:id`.
- **Revoked/expired sessions:** Marked `revokedAt` immediately on logout, session revocation, password change, or account deletion. Recommended production job: periodically delete rows where `expiresAt < now() - 30 days`.
- **Audit logs:** Retained for security/moderation accountability without plaintext secrets. Recommended production policy: define a formal retention window (e.g. 90–365 days) based on legal requirements.
