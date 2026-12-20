# InferEval capture binding

This document binds inferCRM's agents to `@inferlab/infereval-capture` (FAC-451 follow-up).
Phase 1 took the inventory. Phase 2 routes every site through the package.
Capture is off by default and fails closed.

The package is `@factory-level/infereval-capture` 0.1.0 from GitHub Packages, built from inferops `develop` at `90c7a135f`.
`apps/agent/package.json` installs it under the alias `@inferlab/infereval-capture`.

## Installing the package

The package is private. Every install needs a GitHub token with `read:packages` and access to the `factory-level` package.
`docs/setup.md`, section Package access, has the local, CI, Docker and Vercel setup.
`bun run registry:check` names the missing part. CI and the Docker build run it before `bun install`.

## Code

| File | Role |
| --- | --- |
| `apps/agent/agent/lib/infereval-config.ts` | `INFEREVAL` constants and the Zod schema of the operator file. `readInferevalSettings` parses it once. |
| `apps/agent/agent/lib/infereval.ts` | The composition root and the run registry. `bootInfereval` binds both ports once. `turnRun` opens one `CaptureRun` for each Eve turn. `observeDirectTask` and `observeNestedModel` cover the sites outside the Eve loop. |
| `apps/agent/agent/instrumentation/infereval.ts` | Calls `bootInfereval` in Eve's instrumentation `setup`, before the server loads. Flushes on `flush` and `shutdown`. |
| `apps/agent/agent/hooks/infereval.ts` | The Eve hook: lifecycle, input, tool calls, approvals, questions and delegation |
| `apps/agent/agent/subagents/*/hooks/infereval.ts` | The same hook for the runner and builder subagents |
| `apps/agent/agent/lib/infereval-model.ts` | Wraps the selected model at each step. Records `catalog.offered`, `model.request` and `model.response` or the failure at the provider call. |
| `apps/agent/agent/lib/infereval-price.ts` | Price receipts and the model that answered, parsed from the AI Gateway's provider metadata |
| `apps/agent/agent/lib/perplexity-api.ts` | The Perplexity request, its usage and cost, and its completion for capture |
| `packages/validation/src/eve-stream.ts` `parseEveStepReference` | Parses Eve's step event at the boundary |

## Runtimes

| Process | Runtime | Agent work |
| --- | --- | --- |
| `apps/agent` | Eve 0.69.0. `eve dev` and `eve start` on Bun 1.4.0. Vercel functions when deployed with Eve. | All model calls, tool calls and approvals |
| `apps/api` | Bun 1.4.0 (`bun src/main.ts`); Vercel function at `apps/api/api/index.ts` | Writes `AgentTask` and conversation rows only. No model call. |
| `apps/app`, `work/` | Next.js and Refine | No agent work |

No inferCRM process runs on Cloudflare Workers.
AGENTS.md puts all intelligence in `apps/agent`. The API calls no model.

## Inventory

### Admission and lifecycle

| # | Site | File and function | What happens | Capture today |
| --- | --- | --- | --- | --- |
| L1 | Task enqueue | `apps/api/src/agent/agent-trigger.service.ts`, `apps/api/src/mcp/mcp-connections.service.ts`, `packages/db/src/slack-inventory.ts`, `apps/agent/agent/lib/tasks.ts` `scheduleTask` | Writes an `AgentTask` row. This is intent, not execution. | None |
| L2 | Task lease | `apps/agent/agent/lib/tasks.ts` `claimDue` | Leases due rows. `attempts + 1` is the attempt number. | None |
| L3 | Direct lane | `apps/agent/agent/lib/dispatch.ts` `runVisibleLane`, `runDirect`, `handleDirect` | Runs `brand`, `portrait`, `slack-people-match`, `slack-channel-join`, `agent-event`, `mcp-tool-discovery` with no model | None |
| L4 | Research lane | `apps/agent/agent/lib/dispatch.ts` `runResearchLane`, `beginResearch`, `linkSession` | Starts one Eve session for each leased task through the `crm` channel | `AgentTask.sessionId` |
| L5 | Dispatch triggers | `apps/agent/agent/schedules/dispatch.ts`; `apps/agent/agent/channels/crm.ts` `POST /internal/crm/dispatch`, `/agent-dispatch`, `/builder-dispatch` | Cron and on-demand drains of L4, L7 and L8 | None |
| L6 | Task settlement | `apps/agent/agent/channels/crm.ts` events `session.waiting`, `session.completed`, `turn.failed`, `turn.cancelled`; `closeTask` | Completes the task and settles enrichment | `AgentTask.outcome` |
| L7 | Deployed agent run | `apps/agent/agent/lib/custom-agent-dispatch.ts` `queueDueAgentRuns`, `queueEventAgentRuns`, `dispatchAgentRun`, `finishRun` (`lib/run-runtime.ts`), `failRun`, `cancelRun` | Queues an `AgentRun` and sends it with `purpose: team-agent` to the `agent_runner` subagent | `AgentRun` status, `AgentRunEvent` rows |
| L8 | Builder chat | `apps/agent/agent/lib/custom-agent-dispatch.ts` `dispatchBuilderSubmission`; `apps/agent/agent/subagents/agent_builder` | Sends a queued builder submission with `purpose: builder` | `AgentEvent` rows (encrypted when a key is set) |
| L9 | Rep chat | `apps/agent/agent/channels/eve.ts` `repFromCrm` | A rep's chat turn. The bridge JWT subject is the CRM user. | `AgentEvent` rows |
| L10 | Run cancel | `apps/agent/agent/channels/crm.ts` `POST /internal/crm/cancel-run` | Cancels the Eve turn of a run | `AgentRun` status |

### Model calls

| # | Site | File and function | Who invokes it | Capture today |
| --- | --- | --- | --- | --- |
| M1 | Root agent step | `apps/agent/agent/agent.ts` `defineDynamic`; `lib/model.ts` `selectedModel` | Eve. The model is a gateway ID string, or `lib/subscription-model.ts` in local dev. | `hooks/audit.ts` stores `step.completed` usage. `hooks/telemetry.ts` sends `step.failed` to PostHog. |
| M2 | Runner step | `apps/agent/agent/subagents/agent_runner/agent.ts` | Eve. The model is the immutable version's `modelId`. | Same as M1, plus `AgentRun` token and cost totals |
| M3 | Builder step | `apps/agent/agent/subagents/agent_builder/agent.ts` | Eve | Same as M1 |
| M4 | Local research | `apps/agent/agent/lib/local-research.ts` `localResearch` (`generateObject`) | inferCRM, inside `research_person` | None |
| M5 | Sonar research | `apps/agent/agent/lib/perplexity.ts` `ask` | inferCRM, inside `research_person` and `find_contact_socials` (through `lib/socials.ts`) | None |

### Tool calls

All tool calls run inside Eve. Eve owns the call ID.

| # | Tools | Location |
| --- | --- | --- |
| T1 | 31 root research and chat tools (`agent.ts` is disabled; `mcp.ts` is T4) | `apps/agent/agent/tools/*.ts` |
| T2 | 11 runner tools, among them `create_crm_activity`, `post_slack_message`, `finish_run` | `apps/agent/agent/subagents/agent_runner/tools/` |
| T3 | 9 builder tools, among them `ask_question` and `save_agent_draft` | `apps/agent/agent/subagents/agent_builder/tools/` |
| T4 | Dynamic MCP tools | `apps/agent/agent/tools/mcp.ts`, `lib/chat-mcp.ts`, `lib/mcp-runtime.ts` |

Committed side effects are `AgentAction` rows: `lib/run-runtime.ts` `createRunActivity` and `postRunSlackMessage`, and `lib/mcp-runtime.ts`.
`hooks/audit.ts` `persistMcpActionResult` settles MCP actions from `action.result`.

### Approvals and questions

| # | Site | File | Capture today |
| --- | --- | --- | --- |
| A1 | Write approval | `apps/agent/agent/lib/approval.ts` `sensitiveWrite`, `changeWrite`; used by the `approval:` declarations of 10 root tools | `AgentEvent` rows for `input.requested` and `input.resolved` |
| A2 | MCP call approval | `apps/agent/agent/tools/mcp.ts`, `lib/chat-mcp.ts` | Same |
| A3 | Builder question | `subagents/agent_builder/tools/ask_question.ts`; `channels/crm.ts` `persistBuilderInputRequest` | `AgentConversation.pendingInputRequests` |

### Existing evidence and logging

| Code | What it is | Phase 2 |
| --- | --- | --- |
| `hooks/audit.ts` | The product's run timeline and token totals. The UI reads it. | Keep. It is a product feature, not capture. |
| `hooks/telemetry.ts` | PostHog error counters | Keep. It follows `docs/telemetry.md`. |
| `hooks/activity.ts` | Console lines in development | Keep |
| `evals/agent-builder.eval.ts` | `eve eval` builder eval against a real model | Keep. It is not run evidence. |

`main` has no InferEval capture code.
The unmerged branch `calv-io-n/infereval-collection` has bespoke capture.
It has 79 files and about 13,600 added lines, with no pull request.
Its core is `apps/agent/agent/lib/operational.ts`, `packages/validation/src/operational/`, Eve hooks and instrumentation, and `patches/eve@0.69.0.patch`.
It also changes task, builder and run ownership logic that is not capture.

## Adapter mapping

Each Eve turn is one `CaptureRun`: `capture.session(source, { runId: "<session id>:<turn id>", episodeId })`.
The hook and the model wrapper share the run through a process registry.
The first of them to see a turn opens its run.
A run first seen after its turn started opens with `resumed`. Its first event is then `run.resumed`.
Every hook observation has a key, so an at-least-once redelivery records once.

| Site | Code | Events |
| --- | --- | --- |
| L1 | None | Intent only. Queue admission is not execution. |
| L2, L4 | `dispatch.ts` `taskAuth` adds `taskId` and `taskAttempt` to the session attributes. The hook reads them. | `run.admitted` at `turn.started`. Entrypoint `crm.task.research`, episode the task ID. |
| L3 | `dispatch.ts` `runDirect` calls `observeDirectTask` | `run.admitted`, one `run.terminal` (`completed` or `failed`), `capture.seal`. Run `<task id>:<attempt>`. |
| L5 | No events of its own | The triggers start L4, L7 and L8. |
| L6, L7, L8, L9 | Hook `turn.completed`, `turn.failed`, `turn.cancelled` | `run.terminal`, then `capture.seal`. Entrypoints `crm.agent-run`, `crm.builder`, `crm.chat`. |
| L10 | Hook `turn.cancelled` | `run.cancellation.observed("turn_cancelled")`, then `run.terminal` `cancelled` |
| Input | Hook `message.received` | `input.prepared` |
| M1, M2, M3 | `agent.ts`, `agent_runner/agent.ts`, `agent_builder/agent.ts` select through `observedStep` when capture is on | `catalog.offered` (the offered tool schemas), `model.request` (`agent-step`), `model.response` with usage, or `native.event` `model.failed` |
| M4 | `local-research.ts` calls `observeNestedModel` | `model.request` `structured-draft` and its response on the session's open run |
| M5 | `perplexity.ts` `ask` calls `observeNestedModel` | `model.request` `chat` and its response on the session's open run |

`research_person` and `find_contact_socials` put the Eve session in `focus`, so M4 and M5 join the calling session's run in every session kind.

### Model cost

Every `model.request` names the requested provider and model. Every `model.response` names the provider and model that answered, the usage, and a price receipt.

| Model path | Answered | Usage | Price receipt |
| --- | --- | --- | --- |
| AI Gateway step (M1 to M3) | `providerMetadata.gateway.routing` (`finalProvider`, `resolvedProviderApiModelId`), then the response model id | The step's usage, with the 1-hour cache write from the provider's raw usage | `providerMetadata.gateway.cost`, the cost Eve already records as `costUsd`: `source: provider`, `billing: billed` |
| AI Gateway step with no cost in its metadata | As above | As above | `source: unavailable` |
| Local subscription (M1 to M4, development only) | The reply's `model` | The reply's OpenAI-compatible `usage` | `amount_usd: null`, `source: unavailable`, `billing: plan_estimate`. A subscription has no per-call price. |
| Perplexity (M5) | The reply's `model` | The reply's `usage` | `usage.cost.total_cost`: `source: provider`, `billing: billed`. A reply without it is `source: unavailable`. |

`source: unavailable` is used only in those three places. No inferCRM model call runs outside an Eve session, so the one-shot `Capture.model` path has no site here.
| T1 to T4 | Hook `actions.requested`, `action.result` | `run.tool.called`, then `run.tool.result`, `run.tool.error` or `run.tool.denied` (status `rejected`) |
| A1, A2 | Hook `input.requested`, `input.resolved` with kind `tool-approval` | `run.approval.requested`, `run.approval.answered` (`approved`, `declined`, `cancelled`, `expired`). An approval or a denial has `decided_by: { kind: "principal" }`. Eve does not say who answered, so there is no `principal_id`. A cancelled or ignored request has no `decided_by`. |
| A3 and session limits | Hook `input.requested`, `input.resolved` | `native.event` `input.requested` and `input.resolved`. A question is not an approval. |
| Subagent call | Hook `actions.requested` with kind `subagent-call` | `run.delegate` records `delegation.started`. The child run takes the parent claim. `run.delegation.result` records the child's result. The parent cannot see the child's episode, so `child_capture` is `unverified`. |

`run.catalog` receives the full tool schemas. The package applies the canonical bound: at most 150 tools, descriptions cut to 512 characters, a digest for each input schema, and the full schemas only when they all fit. inferCRM does no trimming of its own.

`AgentAction` outcomes follow the contract's action-outcome rule. The runner tools pass `actionCapture(ctx.session.id, ctx.callId, ctx.toolName)` to `run-runtime.ts`. Each event links `action_id` (the `AgentAction` id), `origin_run_id` (the turn's run) and `origin_call_id` (the tool call).

| `AgentAction` outcome | Event |
| --- | --- |
| `SUCCEEDED` (CRM activity or Slack post) | `run.action.committed` with `name` and `result.external_id` |
| Slack confirms delivery after the claim ended | `run.action.committed` on the run that made the call. A sealed run gets a late epoch linked to it. |
| Slack post sent, but no receipt (network error, abort, HTTP error, incomplete receipt) | `run.action.unknown` (`slack_delivery_unconfirmed`) |
| `FAILED`, certainly not committed (transaction rolled back, failure before the post, Slack `ok: false`) | `run.tool.error` with the link |
| `FAILED` by an authorization refusal (Slack not connected, missing scope) | `run.tool.denied` with the link |

A linked `tool.error` or `tool.denied` marks its call as settled on the open run. The hook then skips its own unlinked copy of that call's result. No action is undone in inferCRM, so `run.action.undone` has no site.

Approval rules in `apps/agent/agent/lib/approval.ts` and `mcp-runtime.ts` decide before any input is requested. A rule denial reaches the hook as a `rejected` result, which is recorded as `tool.denied`. A rule approval records no approval event.

## Ports

`bootInfereval` reads `CRM_INFEREVAL_CONFIG` once and binds both ports:

```ts
createCapture({
  app: "infercrm",
  runtime: "eve",
  collector: createSpoolCollector({ ...limits, directory, payload: mode, revision, scopes }),
  policy: staticPolicy({ revision, apps: { infercrm: mode } }),
});
```

- **PolicyPort**: `staticPolicy` from the operator file. Every read still runs behind the package guard.
  `remotePolicy` replaces it when InferOps serves `GET /evaluation/capture-policy`.
- **SinkPort**: the `./node` spool, a private (0700) directory from the same file.
  The scope allowlist is this instance's company and Space only.
- **Off**: no variable, an unreadable or invalid file, `enabled: false`, or no `INFERLAB_TENANT_ID`.
  Each case binds nothing, logs the reason (except unset) and changes no agent behaviour.
  Model selection then stays exactly as it was.
- **On**: the agents select a live model object at every step, so the wrapper can see the provider call.
  A gateway model ID becomes `gateway(id)` from `ai`.

The file is documented in `.env.example`. The API does not read it, so `env.validation.ts` does not change.
`turbo.json` passes the variable through.

## Scope identity

| Contract field | inferCRM source | Mapping |
| --- | --- | --- |
| `central.company_id` | `INFERLAB_TENANT_ID` | Set by the InferOps provisioner. Absent means no capture: the source is unmapped and the collector refuses it. |
| `central.space_id` | `INFEROPS_SPACE_ID` | Set by the InferOps launcher. Absent means no Space in the source and no match in a Space allowlist. |
| `central.principal_id` | The InferOps user ID from the CRM `account` row with `providerId: "inferops"` and `accountId: "<issuer>|<user id>"` | Only for a session whose Eve principal is a CRM user (L8, L9, a manual run in L7). A CRM user with no InferOps account gives no principal. The lookup is cached for 5 minutes. |
| No principal | Eve app principal `eve:app` (L2 to L7 scheduled work) | `central.principal_id` stays empty: the principal is unmapped, not invented. `native.principal_id` is `eve:app`. |
| `central.mapping` | | Always `partial`. inferCRM verifies no central grant. |
| `central.admitted_scopes` | | Always empty |
| `source.app` | | `infercrm`, from the binding. Never from a request. |
| `source.runtime` | | `eve` |

The `CaptureScope` passed to the port is `{ tenantId, spaceId?, principal? }` built from the values above.
inferCRM has no `authorization.grantsVersion`, so the source has no grant basis.
inferCRM is single-workspace (`WORKSPACE_ID = "workspace"`). The CRM workspace is not a Space.

## Tests

| Test | What it proves |
| --- | --- |
| `apps/agent/test/infereval.spec.ts` | Settings parsing; the canonical workload through the real hook and model wrapper passes `assertConformance` (`agent`); hook redelivery records once; approvals and a denied call; provider-billed receipts, the answering model and the 1-hour cache split on the canonical workload; a Perplexity call with and without a reported cost; the subscription plan receipt; a direct task attempt; off when unconfigured; nothing recorded when the policy read fails or answers off, and the business result is unchanged |
| `apps/agent/test/infereval-actions.integration.spec.ts` | Each `AgentAction` outcome against a real database with a stubbed Slack API: committed CRM activity, committed Slack post, delivery confirmed after the claim ended (same run, origin links), unknown delivery, a rejection recorded once as a linked `tool.error` when the hook also reports it, and a permission refusal as a linked `tool.denied` with no `tool.error` |
| `apps/agent/test/infereval-conformance.integration.spec.ts` | The real entrypoint. It copies the agent tree and adds the canonical `conformance_lookup` tool. It serves the kit's scripted model on 127.0.0.1 through the existing local-subscription model path, and starts `eve dev`. It sends the canonical prompt to `POST /eve/v1/session`, reads the spool and passes `assertConformance` (`agent`, workload v2). Each response carries the reported usage, the answering model and the subscription plan receipt. |

The integration test runs only with `CRM_INFEREVAL_CONFORMANCE=1`.
It needs `DATABASE_URL` for a migrated database and Node 24 on `PATH` for Eve.

```bash
CRM_INFEREVAL_CONFORMANCE=1 DATABASE_URL=<migrated throwaway database> \
  bun test apps/agent/test/infereval-conformance.integration.spec.ts
```

## Limits

- The run registry lives in one process. A child subagent run gets its parent claim only when the parent's hook ran in the same process first.
- The model wrapper can open a run before the hook does. Eve's model resolver has no session parent, so such a child run has no parent claim.
- `cancellation.requested` is not recorded. The cancel route knows the run, not the Eve turn.
- An action outcome reaches the turn's run only when the runner tool runs in the same process as the turn's hook.
- Vercel functions have no durable spool directory. Capture there needs `httpSink`, which is not bound.
- `remotePolicy` waits for the InferOps endpoint.

## Coordinator decisions (2026-12-17)

- G1 to G7 go in the package. inferCRM adds no workaround for them.
- The PolicyPort is `staticPolicy` from `CRM_INFEREVAL_CONFIG`, default off. `remotePolicy` replaces it when the InferOps endpoint exists.
- Phase 2 builds on `main`. It ignores `calv-io-n/infereval-collection` and ports none of its changes.
- Scheduled work with no principal is recorded as an unmapped principal. No principal is invented.
