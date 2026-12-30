# Secure-Real-Time-Chatting-Application

A secure and privacy-focused real-time chatting application developed as a Software Engineering group project, applying Ethical Engineering, Privacy by Design, Shift-Left Security, and Software Supply-Chain Protection.

## Project Structure

```text
backend/              # Express 5 + Socket.IO + Prisma 6 (PostgreSQL) API
  prisma/             # schema.prisma, migrations/, seed.ts
  src/
    config/           # env.ts, db.ts
    middleware/       # requireAuth & requireRole JWT middleware
    modules/          # audit, auth, blocks, conversations, messages,
                      # privacy, reports, sessions, users
    socket/           # JWT-authenticated Socket.IO server
    utils/            # bcrypt password hashing, JWT & SHA-256 token helpers
  tests/              # Vitest unit, auth, validation, and Socket.IO tests

frontend/             # Next.js 16 (App Router) + React 19 + socket.io-client
  src/
    app/
      (auth)/         # /login, /register
      (main)/         # /chat (real-time messaging UI)
      moderation/     # /moderation (moderator/admin reports & audit logs)
      privacy-policy/ # /privacy-policy
      settings/       # /settings (profile, active sessions, blocks, privacy)
    components/       # AuthProvider context
    lib/              # typed API client, token storage, Socket.IO helper, types

docs/
  architecture/       # Design docs, diagrams, ERD, and API documentation
  ethics/             # Ethical analysis (ACM Code of Ethics)
  privacy/            # Privacy policy, retention, and deletion documentation
  sbom/               # CycloneDX SBOM output
  security/           # Threat model, scan results, and incident response docs
```

## Prerequisites

- **Node.js** (LTS / v20+) and `npm`
- **PostgreSQL** (local instance or Docker)

## Local Setup

### 1. Configure Environment Variables

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Update `backend/.env` with your PostgreSQL `DATABASE_URL` and strong random values for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (e.g. `openssl rand -hex 32`).

### 2. Install Dependencies

```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. Apply Database Migrations & Seed Dev Accounts

```bash
cd backend
npm run prisma:generate
npx prisma migrate deploy
npm run prisma:seed
```

> **Note:** If your PostgreSQL user has `CREATEDB` privileges, you can use `npm run prisma:migrate -- --name <name>` for new migrations. Otherwise, generate migrations with `prisma migrate diff` and apply with `npx prisma migrate deploy`.

`npm run prisma:seed` is idempotent and creates sample local accounts using `SEED_DEFAULT_PASSWORD` (default: `SecureChat123!`):

| Email | Username | Role |
|---|---|---|
| `admin@securechat.local` | `admin` | `ADMIN` |
| `mod@securechat.local` | `moderator` | `MODERATOR` |
| `alice@securechat.local` | `alice` | `USER` |
| `bob@securechat.local` | `bob` | `USER` |

### 4. Run the App

Open two terminals:

```bash
# Terminal 1 — Backend API + Socket.IO (http://localhost:4000)
cd backend
npm run dev

# Terminal 2 — Frontend Web App (http://localhost:3000)
cd frontend
npm run dev
```

Verify the API health endpoint at `http://localhost:4000/health` (`{"status":"ok"}`).

## Scripts

### Backend (`backend/`)
- `npm run dev` — Start API + Socket.IO with hot reload (loads `.env`)
- `npm run build` — Compile TypeScript to `dist/`
- `npm run start` — Run compiled production build
- `npm run typecheck` — Type-check without emitting files
- `npm test` — Run backend unit, validation, security, and Socket.IO tests
- `npm run test:integration` — Run DB-backed integration tests against `DATABASE_URL`
- `npm run prisma:validate` — Validate `prisma/schema.prisma`
- `npm run prisma:generate` — Generate Prisma Client
- `npm run prisma:seed` — Seed local development accounts and sample chat

### Frontend (`frontend/`)
- `npm run dev` — Start Next.js dev server
- `npm run build` — Build production bundle
- `npm run typecheck` — Type-check without emitting files (`strict: true`)
- `npm run test:e2e` — Run Playwright E2E tests (requires backend & frontend running)

## Implemented Features

- **Auth & Sessions:** Register, login, JWT access + rotating SHA-256-hashed refresh tokens, logout, active session list and revocation.
- **Real-Time Messaging:** JWT-authenticated Socket.IO rooms, live `message:new` / `message:updated` / `message:deleted`, typing indicators, REST fallback.
- **Conversations & Users:** Public user search, direct chats (with block enforcement), message editing and soft deletion (content cleared on delete), display name updates.
- **Safety & Moderation:** User blocking/unblocking, message reporting, moderator/admin reports queue (`OPEN`, `REVIEWING`, `RESOLVED`, `DISMISSED`), audit logs.
- **Privacy by Design:** Policy consent tracking, JSON data export, account soft deletion and PII anonymization.

## Docker Builds

Both services include multi-stage, non-root (`USER node`) production Dockerfiles:

```bash
docker build -t securechat-api ./backend
docker build -t securechat-web \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com \
  --build-arg NEXT_PUBLIC_SOCKET_URL=https://api.example.com \
  ./frontend
```

## CI/CD & Security Workflows

- [ci.yml](./.github/workflows/ci.yml) — runs backend (PostgreSQL service, Prisma validate/generate/migrate, typecheck, build, unit & integration tests) and frontend (typecheck, build).
- [sbom.yml](./.github/workflows/sbom.yml) — generates CycloneDX SBOMs for both apps and uploads them as artifacts.
- [semgrep.yml](./.github/workflows/semgrep.yml) — runs Semgrep SAST for TypeScript, JavaScript, and Node.js.
- [zap.yml](./.github/workflows/zap.yml) — manual OWASP ZAP baseline scan against a staging URL.

## Production Deployment Checklist

1. Set `NODE_ENV=production` on both services (enables `Secure` flag on the `HttpOnly` refresh cookie and enforces strong JWT secrets).
2. Generate unique `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values (at least 32 random bytes, e.g. `openssl rand -hex 32`).
3. Set `CORS_ORIGIN` to the exact deployed frontend origin(s) (comma-separated if multiple).
4. Serve both frontend and backend strictly over **HTTPS / WSS**.
5. Run `npx prisma migrate deploy` against the production PostgreSQL database (never run `prisma:seed` in production).
6. Schedule periodic cleanup of expired/revoked `Session` rows and define an `AuditLog` retention policy.
7. Move HTTP and Socket.IO rate-limit counters to Redis before scaling beyond a single backend instance.
8. Plan and test the `prisma@8` major upgrade to clear the 4 transitive high-severity CLI advisories noted in [docs/security/README.md](./docs/security/README.md).
