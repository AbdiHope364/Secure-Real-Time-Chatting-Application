FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
ARG INTERNAL_API_URL
ARG APP_ORIGIN
ENV INTERNAL_API_URL=$INTERNAL_API_URL APP_ORIGIN=$APP_ORIGIN
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @securechat/web build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
