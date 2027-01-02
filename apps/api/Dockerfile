FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
ARG DATABASE_URL=postgresql://build:build@localhost:5432/build
ENV DATABASE_URL=$DATABASE_URL
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @securechat/api build
RUN pnpm --filter @securechat/api --prod deploy /out

FROM build AS migrate
CMD ["pnpm", "--filter", "@securechat/database", "exec", "prisma", "migrate", "deploy"]

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 4000
CMD ["node", "dist/src/server.js"]
