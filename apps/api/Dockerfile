FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @securechat/api build
RUN pnpm --filter @securechat/api --prod deploy /out

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 4000
CMD ["node", "dist/src/server.js"]
