# SecureChat Threat Model

## Assets
- User credentials and sessions
- Private messages and conversation membership
- Personal data (email, profile, avatar)
- Reports and audit logs

## Trust boundaries
Browser <-> Next.js frontend <-> Express API <-> PostgreSQL
Browser <-> Socket.IO server (authenticated at connection and per event)

## Threats and countermeasures

| ID | Threat | Category | Countermeasure | Owner | Verified by |
|----|--------|----------|----------------|-------|-------------|
| T-01 | SQL injection | Tampering | Parameterized queries via ORM | Abdulber, Lelisa, Awol, Adnen, Mitiku, Abdi | Semgrep, API tests |
| T-02 | Cross-site scripting in messages | Tampering | Validation, no raw HTML rendering, CSP | Awol | Semgrep rule, ZAP |
| T-03 | Account takeover by brute force | Spoofing | Rate limiting, strong hashing | Abdulber | Rate-limit test |
| T-04 | Reading another user's conversation | Info disclosure | Server-side membership check on every route and socket event | Awol, Adnen | Authorization tests |
| T-05 | Session theft | Spoofing | HttpOnly, Secure, SameSite cookies, session revocation | Abdulber | Cookie flag test, ZAP |
| T-06 | Malicious file upload | Tampering | Type, size and content validation, safe storage | Lelisa | Upload tests |
| T-07 | Vulnerable dependency | Supply chain | pnpm audit, Dependabot, lockfile | Abdi | CI |
| T-08 | Leaked secret | Info disclosure | Env variables, Gitleaks, GitHub secret scanning | Abdi | CI, pre-commit |
| T-09 | WebSocket abuse (unauthenticated join, event flooding) | Spoofing / DoS | Session-cookie and origin checks, per-event authorization, event rate limits, revocation and expiry disconnects | Adnen | Socket.IO authentication, join, revocation, reconnect, and presence tests |
| T-10 | Privacy leakage via search or presence | Info disclosure | Privacy settings enforced server-side, minimal fields returned | Lelisa | Integration tests |
| T-11 | Abuse of report system | Repudiation / abuse | Moderator-only access, audit log | Mitiku | Authorization tests |
| T-12 | Sensitive data in logs | Info disclosure | Log redaction | Abdi | Unit test |

## Residual risks
- No end-to-end encryption: the server can read stored messages.
- Messages rely on HTTPS in transit and database protection at rest.
- Presence counts are held in API-process memory; multi-replica deployments need shared presence state and a Socket.IO adapter.

## Review
Revisit this document at each milestone and after any security finding.
