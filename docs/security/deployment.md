# Deployment Guide

## Requirements

- A server with Docker and Docker Compose
- A domain whose A record points to the server
- Ports 80 and 443 open (80 is needed for certificate issuance)

## First deploy

1. Copy `.env.production.example` to `.env.production`.
2. Fill in every value. Generate secrets with:

   ```sh
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

3. Start the production stack:

   ```sh
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
   ```

   Compose waits for PostgreSQL, applies pending Prisma migrations, and then
   starts the API. The API serves authenticated Socket.IO traffic through
   Caddy at `/socket.io/`; the web client connects to the same HTTPS origin.

4. Open `https://<DOMAIN>` and confirm the padlock.

## Update

```sh
git pull
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

## Rules

- `.env.production` is never committed.
- Only Caddy publishes ports. The database is never exposed.
- Configure a Gmail App Password for password-reset delivery; the production
  API requires all three Gmail variables in `.env.production`.
- Back up the `pgdata` volume before each release.

For local HTTPS, set `DOMAIN=localhost`. Caddy issues a local certificate that your browser may ask you to trust.
