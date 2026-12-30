# Architecture

System architecture, database ERD, REST API specification, and Socket.IO event contract for **SecureChat**.

## High-Level Architecture

```mermaid
flowchart LR
  Browser["Next.js 16 Web Client (localhost:3000)"]
  API["Express 5 REST API (localhost:4000)"]
  WS["Socket.IO Server (localhost:4000)"]
  DB[("PostgreSQL 18 (Prisma 6)")]

  Browser -->|"HTTPS/JSON + Bearer JWT + HttpOnly Refresh Cookie"| API
  Browser <-->|"WebSocket + JWT Handshake"| WS
  API --> DB
  WS --> DB
  API -->|"Broadcast message:new / updated / deleted"| WS
```

- **Frontend (`frontend/`)**: Next.js 16 App Router + React 19 + TypeScript (`strict: true`) + `socket.io-client`. Access tokens stay in memory only; refresh tokens stay in an `HttpOnly` cookie (`securechat_refresh`).
- **Backend (`backend/`)**: Express 5 + Socket.IO 4 + Prisma 6 + Zod 4 + Helmet 9 + `express-rate-limit`. Organized into 9 domain modules under `backend/src/modules/`.
- **Database**: PostgreSQL 18 managed via Prisma migrations under `backend/prisma/migrations/`.

## Entity-Relationship Diagram

Matches [backend/prisma/schema.prisma](../../backend/prisma/schema.prisma).

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ ConversationMember : joins
  Conversation ||--o{ ConversationMember : includes
  Conversation ||--o{ Message : contains
  User ||--o{ Message : sends
  User ||--o{ Block : initiates
  User ||--o{ Block : receives
  User ||--o{ Report : files
  User ||--o{ Report : reported_in
  Message ||--o{ Report : referenced_by
  User ||--o{ AuditLog : performs
  User ||--o{ PrivacyConsent : accepts

  User {
    string id PK
    string email UK
    string username UK
    string passwordHash
    string displayName
    UserRole role
    boolean isActive
    datetime deletedAt
  }

  Session {
    string id PK
    string userId FK
    string refreshTokenHash UK
    string userAgent
    string ipAddress
    datetime expiresAt
    datetime revokedAt
  }

  Conversation {
    string id PK
    boolean isGroup
    string title
    datetime createdAt
    datetime updatedAt
  }

  ConversationMember {
    string id PK
    string conversationId FK
    string userId FK
    MemberRole role
    datetime lastReadAt
  }

  Message {
    string id PK
    string conversationId FK
    string senderId FK
    string content
    datetime editedAt
    datetime deletedAt
  }

  Block {
    string id PK
    string blockerId FK
    string blockedId FK
  }

  Report {
    string id PK
    string reporterId FK
    string reportedUserId FK
    string messageId FK
    string reason
    string details
    ReportStatus status
    datetime resolvedAt
  }

  AuditLog {
    string id PK
    string actorId FK
    string action
    string targetType
    string targetId
    json metadata
  }

  PrivacyConsent {
    string id PK
    string userId FK
    string policyVersion
    datetime acceptedAt
    datetime revokedAt
  }
```

## REST API Reference

All `/api/*` endpoints are protected by `generalApiLimiter` (300 req / 15m). Protected routes require `Authorization: Bearer <accessToken>`.

| Method | Endpoint | Auth / Role | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Liveness check (`{ status: "ok" }`) |
| `POST` | `/api/auth/register` | Public (rate-limited) | Create account, issue JWT + `HttpOnly` refresh cookie |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate, issue JWT + `HttpOnly` refresh cookie |
| `POST` | `/api/auth/refresh` | Cookie / body (rate-limited) | Rotate refresh token and issue new access JWT |
| `POST` | `/api/auth/logout` | Cookie / body | Revoke session and clear refresh cookie |
| `GET` | `/api/auth/me` | Bearer JWT | Return authenticated user profile |
| `POST` | `/api/auth/change-password` | Bearer JWT (rate-limited) | Update password and revoke all active sessions |
| `GET` | `/api/users?q=&limit=` | Bearer JWT | Search active users (public fields only, no email) |
| `GET` | `/api/users/:id` | Bearer JWT | Get single public user profile |
| `PATCH` | `/api/users/me` | Bearer JWT | Update caller's `displayName` |
| `GET` | `/api/blocks` | Bearer JWT | List users blocked by caller |
| `POST` | `/api/blocks/:userId` | Bearer JWT | Block a user (idempotent) |
| `DELETE` | `/api/blocks/:userId` | Bearer JWT | Unblock a user (idempotent) |
| `GET` | `/api/conversations` | Bearer JWT | List caller's conversations with `unreadCount` |
| `POST` | `/api/conversations` | Bearer JWT | Create direct (reuses existing, block-checked) or group chat |
| `GET` | `/api/conversations/:id` | Member | Get conversation details |
| `POST` | `/api/conversations/:id/read` | Member | Update caller's `lastReadAt` timestamp |
| `GET` | `/api/conversations/:id/messages?limit=&cursor=` | Member | Cursor-paginated message history |
| `POST` | `/api/conversations/:id/messages` | Member | Persist message (block-checked) and broadcast `message:new` |
| `PATCH` | `/api/messages/:id` | Sender | Edit non-deleted message and broadcast `message:updated` |
| `DELETE` | `/api/messages/:id` | Sender | Soft-delete message (clears `content`) and broadcast `message:deleted` |
| `GET` | `/api/sessions` | Bearer JWT | List active sessions (no token hashes exposed) |
| `DELETE` | `/api/sessions/:id` | Bearer JWT | Revoke one session |
| `DELETE` | `/api/sessions` | Bearer JWT | Revoke all active sessions |
| `GET` | `/api/privacy/consents` | Bearer JWT | List caller's consent records |
| `POST` | `/api/privacy/consents` | Bearer JWT | Accept a privacy policy version |
| `DELETE` | `/api/privacy/consents/:policyVersion` | Bearer JWT | Revoke consent for a policy version |
| `GET` | `/api/privacy/export` | Bearer JWT | Export caller's personal data as JSON |
| `DELETE` | `/api/privacy/account` | Bearer JWT | Soft-delete and anonymize caller's account |
| `POST` | `/api/reports` | Bearer JWT (rate-limited) | Report a message and/or user |
| `GET` | `/api/reports/mine` | Bearer JWT | List reports submitted by caller |
| `GET` | `/api/reports?status=&limit=` | `MODERATOR` / `ADMIN` | Moderation queue |
| `PATCH` | `/api/reports/:id` | `MODERATOR` / `ADMIN` | Transition report status (`OPEN`, `REVIEWING`, `RESOLVED`, `DISMISSED`) |
| `GET` | `/api/audit?action=&limit=` | `MODERATOR` / `ADMIN` | View recent security & moderation audit logs |

## Socket.IO Event Contract

Handshake authenticates via `socket.handshake.auth.token` (or `Authorization: Bearer ...`). Sockets whose access token `exp` passes are disconnected on the next gated event.

| Direction | Event | Payload | Notes |
|---|---|---|---|
| Client → Server | `presence:list` | `ack({ ok, userIds })` | Returns currently online user IDs |
| Client → Server | `conversation:join` | `{ conversationId }`, `ack` | Verifies conversation membership |
| Client → Server | `conversation:leave` | `{ conversationId }`, `ack` | Leaves room |
| Client → Server | `message:send` | `{ conversationId, content }`, `ack` | Rate-limited (20 / 10s), block-checked, persists & emits `message:new` |
| Client → Server | `typing:start` / `typing:stop` | `{ conversationId }` | Rate-limited (10 / 5s), broadcast to other room members |
| Server → Client | `presence:update` | `{ userId, online }` | Emitted on first connect / last disconnect |
| Server → Client | `message:new` | `Message` | Broadcast on Socket.IO or REST message creation |
| Server → Client | `message:updated` | `Message` | Broadcast on REST edit |
| Server → Client | `message:deleted` | `{ id, conversationId, deletedAt }` | Broadcast on REST soft delete |
