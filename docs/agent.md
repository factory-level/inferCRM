# Agent — `apps/agent`

The maintained documentation lives in [the canonical InferOps reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

This file is a navigation entrypoint. Original source: `28d23fa52be152243367fe4a217959e540e0d4eb`. The canonical page records provider-specific behavior, historical evidence and current integration limits.

The headings below preserve existing repository links. Read the canonical page for the corresponding section.

## Off by default

The agent is off unless `CRM_AGENT_ENABLED=1`. CRM agent work is moving to inferOS as a separate project, so the code stays here, dormant, and keeps its tests.

While it is off:

- `bun run dev` and `bun run start` in `apps/agent` print a notice and exit 0. Nothing starts.
- The API writes no `AgentTask` row. Work that needs the agent answers 403 with the switch message. The agents, conversations and MCP routers answer `FORBIDDEN`.
- The app hides chat, agents, research and re-enrich, the record Agent tab, the agent model and research key settings, MCP connections and the agent parts of the Slack page. `/eve/v1` answers 404.
- Favicons, image copying and existing suggestions keep working.

CI still type-checks, lints and tests `apps/agent`. The capture conformance test runs in its own workflow when `apps/agent` or `bun.lock` changes, with the switch on. No Vercel project deploys the agent.

## Model

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Pictures are copied, never linked

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Two lanes

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Dispatch on demand

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### `POST /internal/crm/verify-key`

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Blank fields are filled on the dispatch tick

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Stale rows are closed on the dispatch tick

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Backfills

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Evidence, not confidence

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Optional by default

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Budget and scheduling

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Three records, no dead ends

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Preambles

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Every session knows who *we* are

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## What may be read, and what may leave

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Sandbox

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Team-agent builder and runner

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## The bridge

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### The panel

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Continuation tokens are namespaced

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Conversations are kept

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Turning it on

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Checking it without a browser

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Watching it work

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### Nothing is researching, and the queue only grows

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

### The continuation token you write is not the one you read

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).

## Tests

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/agent.md).


## Local InferLab suite

`bun run dev suite` from InferOps starts a separate loopback Eve process for each CRM database, only when `CRM_AGENT_ENABLED=1`.
CRM chat, agent building, and deployed agent turns run through the host subscription gateway
rather than Vercel AI Gateway. Local conversation routes retain central relationship grants,
conversation ownership and the owner/admin management requirement for builder changes. The keyless local research tool searches public encyclopedia
sources and attaches source links. It does not replace Sonar's open-web coverage or discover
LinkedIn profiles. The hosted model and research configuration is unchanged.
