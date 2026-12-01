# Connections — rules for AI agents

The maintained documentation lives in [the canonical InferOps reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

This file is a navigation entrypoint. Original source: `28d23fa52be152243367fe4a217959e540e0d4eb`. The canonical page records provider-specific behavior, historical evidence and current integration limits.

The headings below preserve existing repository links. Read the canonical page for the corresponding section.

## The one rule that governs everything here

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Removing a connection is an owner or admin decision

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Connecting Slack is refused at the OAuth endpoints, not in the UI

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Direction is the organising idea

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Destinations: derived or chosen

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Slack needs two grants, not one

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

The connections page also recovers a missing channel inventory. When Slack is
connected and an unfiltered channel read returns no rows, the API queues the
same durable agent task. It never calls Slack itself. A completed empty fill is
valid for `SLACK_INVENTORY.throttleMs`. A fill from before the current Slack
connection does not count, because a reconnect can select another workspace.

## Permissions are shown in groups, not one line each

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Identity matching is connection-level

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## The Questionnaire

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Failure is on the surface

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Irreversible things are bounded in writing

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Layout

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Cards versus flat

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## Brand marks

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).

## MCP connections

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/connections.md).
