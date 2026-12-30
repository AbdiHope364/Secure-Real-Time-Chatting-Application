# Ethical Engineering Analysis

Analysis of **SecureChat** against the **ACM Code of Ethics and Professional Conduct**.

## 1. Contribute to Society and Human Well-Being (ACM 1.1) & Avoid Harm (ACM 1.2)
- Real-time chat platforms can enable harassment, spam, and phishing.
- **Mitigations implemented:**
  - Bidirectional **user blocking** (`POST /api/blocks/:userId`) prevents both new direct conversations and message delivery via REST and Socket.IO.
  - **Abuse reporting** (`POST /api/reports`) lets users flag harmful messages with reason and context directly from `/chat`.
  - **Moderation queue** (`/moderation`) separates `MODERATOR`/`ADMIN` review workflows from normal users.
  - **Rate limiting** reduces spam bursts and brute-force abuse on auth and reporting routes.

## 2. Be Honest and Trustworthy (ACM 1.3)
- The app avoids misleading security claims: messages are protected in transit (when deployed over TLS) and access-controlled server-side, **not** advertised as end-to-end encrypted (E2EE) because server-side moderation and storage currently read message plaintext.
- Failed/successful authentication events do not leak whether an email exists (`Invalid email or password`).
- Logout returns `204` even for invalid/expired tokens to avoid leaking token state.

## 3. Be Fair and Take Action Not to Discriminate (ACM 1.4)
- Report status transitions (`OPEN` → `REVIEWING` → `RESOLVED` / `DISMISSED`) are explicitly tracked and logged in `AuditLog` so moderation actions remain accountable and reviewable.
- Role-based access control (`requireRole`) enforces least privilege so ordinary users cannot access moderation queues or other users' reports.

## 4. Respect Privacy (ACM 1.6) & Honor Confidentiality (ACM 1.7)
- Public user search (`/api/users`) never exposes email addresses.
- Passwords are hashed with `bcryptjs` (12 rounds); refresh tokens are stored only as SHA-256 hashes inside `Session`.
- Failed login audit logs store a SHA-256 email hash rather than plaintext credentials.
- Deleted messages clear stored `content` to `""` immediately.
- Users can export their personal data (`GET /api/privacy/export`), revoke sessions (`DELETE /api/sessions`), manage policy consent (`PrivacyConsent`), and permanently deactivate/anonymize their account (`DELETE /api/privacy/account`).

## 5. Known Ethical Trade-Offs & Future Improvements
- **Plaintext storage vs. moderation:** Server-side moderation requires reading reported message text. A future iteration should evaluate client-side E2EE where only user-submitted report snapshots are shared with moderators.
- **Audit log retention:** Account deletion anonymizes `User` PII while retaining `AuditLog` entries via `onDelete: SetNull` for accountability. Define a documented time-based retention purge before production launch.
- **Accessibility:** Keyboard navigation, focus trapping inside modals, and screen-reader announcements for live incoming messages should be tested and expanded.
