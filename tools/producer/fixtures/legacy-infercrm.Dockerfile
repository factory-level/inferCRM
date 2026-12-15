# docker/infercrm.Dockerfile — one company's InferCRM instance (FAC-300, ADR 0023).
#
# The build CONTEXT is not this repository: it's the approved release's source, the exact bytes
# `git archive --format=tar <commit>` of the CRM fork gives for the manifest in
# config/releases/approved/ (`_build.yml` build-infercrm checks the digest before building). So
# the image is a pure function of a reviewed release, never of a branch.
#
# What runs: the API only (`apps/api`), on Bun. The CRM's web UI (`apps/app`) and agent
# (`apps/agent`) are in the source but never started. No `.env` is read: a release can't carry one
# (scripts/release.mjs refuses it), the build deletes any that appears, and every setting is a real
# environment variable set by infra/deploy/infercrm. Telemetry is off in the image itself.
# Production mail, enrichment and schedules stay off because their credentials (OAuth clients,
# CRON_SECRET, BLOB, AI keys) are never set (ADR 0023 O10).
#
# Start: `prisma migrate deploy` (the release's own migrations, idempotent) and then the API, so a
# new revision brings its schema with it. No seed: the seed is demo data, and a company's CRM starts
# empty.

# The fork's toolchain (its package.json `packageManager`).
ARG BUN_VERSION=1.4.0
FROM oven/bun:${BUN_VERSION}-slim

WORKDIR /app
COPY . .
# A release never carries an environment file; make sure none is in the image either.
RUN find . -name '.env' -not -path './node_modules/*' -delete \
 && test -z "$(find . -name '.env' -not -path './node_modules/*')"
# Frozen: the release's own lockfile. Workspace lifecycle scripts run: `prisma generate` is one,
# and its config resolves DATABASE_URL without connecting, so this one step gets a placeholder that
# never reaches the image (the real value is set at run time).
RUN DATABASE_URL=postgres://build:unused@127.0.0.1:1/build bun install --frozen-lockfile

ENV NODE_ENV=production \
    CRM_TELEMETRY_DISABLED=1 \
    DO_NOT_TRACK=1 \
    HOST=0.0.0.0 \
    PORT=8080

USER bun
EXPOSE 8080
WORKDIR /app/apps/api
CMD ["sh", "-c", "cd /app/packages/db && bun run db:deploy && cd /app/apps/api && exec bun src/main.ts"]
