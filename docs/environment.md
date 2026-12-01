# Environment

The maintained documentation lives in [the canonical InferOps reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

This file is a navigation entrypoint. Original source: `28d23fa52be152243367fe4a217959e540e0d4eb`. The canonical page distinguishes native CRM setup from integrated development.

The headings below preserve repository links. Read the canonical reference for the corresponding topic.

## One `.env`, at the repo root

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## A new variable has three homes, not two

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Required

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Where things are

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## `IS_MARKETING` — landing page flag, off by default

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## `CRM_LOCAL_DEV` — local development mode

`"1"` turns on a mode for a local install that has no identity provider and no
Context key. `isLocalDev()` (`apps/app/lib/local-dev.ts`) is the web app's only reader;
the API reads it once in `main.ts`.

- **Only the literal `1`, and never in production.** `NODE_ENV=production` turns it
  off whatever the variable says. A deployed install keeps every gate.
- **`/sign-in` shows one button.** It posts to `POST /api/dev/login`, which signs you
  in as `dev@localhost`. The route answers 404 when the mode is off, and 403 unless
  the request comes from its own origin on `localhost` or `127.0.0.1`.
- **The key gate reads `settled`.** `readResearchGate` does not ask the API. It moves
  the gate, not the capability: with no key, a `brand` task still settles `SKIPPED`
  and each new company stays `PENDING`.
- **The API listens on `127.0.0.1`.** Without the mode it listens on every interface,
  which a container needs.
- Declared in `passThroughEnv` in `apps/app/turbo.json` and `apps/api/turbo.json`, and
  in `env.validation.ts`.

## Typed, validated env

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Builder chat encryption

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Optional: what the agent can do

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

### The Context key is asked for, not configured

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Mailbox sync

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Telemetry is on, and turning it off is one variable

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).

## Not env vars

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/environment.md).
