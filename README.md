# Secure-Real-Time-Chatting-Application

A secure and privacy-focused real-time chatting application developed as a Software Engineering group project, applying Ethical Engineering, Privacy by Design, Shift-Left Security, and Software Supply-Chain Protection.

## Monorepo Structure

Managed with `pnpm` workspaces (`pnpm@9.15.4`) and Turborepo (`turbo`).

```text
apps/
  api/                # @securechat/api — Backend API scaffold
                      # Modules: audit, auth, blocks, conversations, messages,
                      #          privacy, reports, sessions, users
  web/                # @securechat/web — Web frontend scaffold (Next.js App Router)
                      # Routes: (auth), (main), moderation, privacy-policy, settings
packages/
  database/           # @securechat/database — Prisma schema, migrations, seed, client
  shared/             # @securechat/shared — Shared schemas, types, and socket events
  eslint-config/      # @securechat/eslint-config — Shared ESLint configuration
  typescript-config/  # @securechat/typescript-config — Shared TS base config
docs/
  architecture/       # Design docs, diagrams, ERD, and API documentation
  ethics/             # Ethical analysis (ACM Code of Ethics)
  privacy/            # Privacy policy, retention, and deletion documentation
  sbom/               # CycloneDX SBOM output
  security/           # Threat model, scan results, and incident response docs
.github/
  dependabot.yml
  workflows/          # ci.yml, sbom.yml, semgrep.yml, zap.yml
```

## Local Setup

1. Copy environment variables and replace placeholder secrets:
   ```bash
   cp .env.example .env
   ```
2. Start local PostgreSQL (`postgres:16-alpine` on port `5432`):
   ```bash
   docker compose up -d
   ```
3. Install dependencies and run workspace scripts once package dependencies are configured:
   ```bash
   pnpm install
   pnpm dev
   ```

## Available Root Scripts

- `pnpm dev` — Run development servers via Turborepo
- `pnpm build` — Build workspace packages
- `pnpm lint` — Run linting across workspaces
- `pnpm test` — Run tests across workspaces
- `pnpm typecheck` — Run TypeScript type checks

## Current Status

The repository is currently at the initial monorepo scaffold stage. Package dependencies, `tsconfig.json` files, Prisma models, application modules, and GitHub Actions workflow jobs (`sbom.yml`, `semgrep.yml`, `zap.yml`, and full checks in `ci.yml`) still need to be added.
