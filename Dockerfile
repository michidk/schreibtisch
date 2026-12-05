# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4 AS app
WORKDIR /app
ENV NODE_ENV=production \
    CODEX_PROVIDER=false \
    APP_HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    PROVIDER_SECRETS_DIR=/data/provider-secrets
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production && mkdir -p /data && chown bun:bun /data
COPY --from=build /app/dist/client ./dist/client
COPY --from=build /app/src ./src
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/scripts/production.ts /app/scripts/http.ts /app/scripts/launch.ts /app/scripts/start.ts ./scripts/
USER bun
EXPOSE 3000
CMD ["bun", "scripts/start.ts"]
