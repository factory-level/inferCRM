ARG BUN_VERSION=1.4.0
FROM oven/bun:${BUN_VERSION}-slim

WORKDIR /app
COPY . .
RUN find . -name '.env' -not -path './node_modules/*' -delete \
 && test -z "$(find . -name '.env' -not -path './node_modules/*')"
RUN --mount=type=secret,id=node_auth_token \
    printf '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}\n' > "$HOME/.npmrc" \
 && export NODE_AUTH_TOKEN="$(cat /run/secrets/node_auth_token 2>/dev/null)" \
 && { test ! -f tools/registry-auth/check.ts || bun tools/registry-auth/check.ts; } \
 && DATABASE_URL=postgres://build:unused@127.0.0.1:1/build bun install --frozen-lockfile \
 && rm "$HOME/.npmrc"

ENV NODE_ENV=production \
    CRM_TELEMETRY_DISABLED=1 \
    DO_NOT_TRACK=1 \
    HOST=0.0.0.0 \
    PORT=8080

USER bun
EXPOSE 8080
WORKDIR /app/apps/api
CMD ["sh", "-c", "cd /app/packages/db && bun run db:deploy && cd /app/apps/api && exec bun src/main.ts"]
