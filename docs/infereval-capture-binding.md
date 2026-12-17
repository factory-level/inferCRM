# InferEval capture binding

This document binds inferCRM's agents to `@inferlab/infereval-capture`.
It is phase 1 of the FAC-451 follow-up. Phase 1 changes no code.
Phase 2 installs the package after it is published.

The package source is read from the inferops worktree `infereval-capture-adapter`.
That worktree is at develop `5237751b6` with uncommitted adapter work.
The contract is `docs/agent/architecture/infereval-collection.md` in that worktree.
The inferCRM baseline is `main` at `a7942c5`.

## What the package gives

| Part | Export | Use in inferCRM |
| --- | --- | --- |
| Port | `createCaptureAdapter({ app: "infercrm", runtime: "eve" })` | One `CapturePort`, bound once |
| Source | `port.source(scope, entrypoint, native)` | One prepared source for each run |
| Epoch | `port.run(source, runId, missing)` | One `CaptureSession`; `emit` and `seal` |
| Model call | `port.model(source, operation, request, invoke)` | Model calls that inferCRM itself invokes |
| Worker attempt | `port.attempt(ctx, entrypoint, runId, native)` | A leased task attempt with one terminal |
| PolicyPort | `configureCapturePolicy(reader)` | `readPolicy(scope, app)` gives `{ mode, revision }` |
| SinkPort | `createCaptureCollector(config, makeSink)` and `configureOperationalCollection` | Where the events go |

The package has no `tool` call. A tool call is a set of `emit` calls on the epoch.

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

The Eve sites use `defineInstrumentation` from `eve/instrumentation`.
Its lifecycle events are `model.call.*`, `step.attempt.*`, `action.*`, `tool.call.*`, `input.*`, `turn.*` and `session.*`.
A start event and its end event share an `idempotencyKey`.
`ctx.state` survives durable suspension.
Instrumentation is the right seam because Eve, not inferCRM, invokes the model.
`hooks/audit.ts` stays separate. Hooks are at-least-once, and a retried step emits new event IDs.

| Site | Adapter call | Events |
| --- | --- | --- |
| L1 | None | Intent only. The contract does not count queue admission as execution. |
| L2 + L4 | `port.source(scope, "crm.task.research", native)`, then `port.run(source, runId)` at session start | `run.admitted` with the task kind, reason and attempt number |
| L3 | `port.attempt({ scope, jobId: task.id }, "crm.task.direct", attemptId, native)` | `run.admitted`, `native.event`, one `run.terminal`, `capture.seal`. No model events. |
| L6 | The same epoch | `run.terminal` (`completed`, `failed`, `cancelled`, `waiting`), then `capture.seal` |
| L7 | `port.source(scope, "crm.agent-run", native)` | `run.admitted` at `dispatchAgentRun`, `run.terminal` from `finishRun`, `failRun` or `cancelRun` |
| L8 | `port.source(scope, "crm.builder", native)` | `input.prepared`, `run.terminal` |
| L9 | `port.source(scope, "crm.chat", native)` | `input.prepared`, `run.terminal` |
| L10 | The run's epoch | `cancellation.requested`, then `cancellation.observed` on `turn.cancelled` |
| M1, M2, M3 | `session.emit` from `model.call.started`, `model.call.completed` and `model.call.failed`. `port.model` does not fit (gap G1). | `catalog.offered`, `model.request`, `model.response`, or `native.event` `model.failed` |
| M4 | `port.model(source, "structured-draft", request, invoke)` | One nested model epoch with `origin_run_id` |
| M5 | `port.model(source, ?, request, invoke)`. No operation fits (gap G3). | One nested model epoch |
| T1 to T4 | `session.emit` from `action.started`, `action.completed` and `action.failed` | `tool.requested`, `tool.dispatched`, `tool.result` or `tool.error` with Eve's call ID as `call_id` |
| `AgentAction` writes | `session.emit` | `action.committed`, or `action.unknown` when the write outcome is unknown |
| A1, A2 | `session.emit` from `input.requested` and `input.resolved` | `approval.requested`, `approval.decided`; `tool.denied` on denial |
| A3 | `session.emit` | `approval.requested` with `payload.type: question`, `approval.decided` |
| Subagent call | `session.emit` on the parent | `delegation.started`, `delegation.result`. The child epoch carries `parent_call_id`. |

Episode and run identity:

| Lane | `episode_id` | `run_id` |
| --- | --- | --- |
| Research task | `AgentTask.id` | `<task id>:<attempt>` |
| Direct task | `AgentTask.id` | `<task id>:<attempt>` |
| Deployed run | `AgentRun.id` | `<run id>:<eve turn id>` |
| Builder | `AgentConversation.id` | `<submission id>` |
| Rep chat | Eve session ID | `<session id>:<turn id>` |

No central UUID replaces a native ID. Eve session, turn and step IDs go in `source.native`.

## Ports

Both ports are installed once, in `apps/agent/agent/instrumentation/infereval.ts`.
Eve awaits instrumentation `setup` before it loads the server entry.
The file binds the PolicyPort and the SinkPort and exports the `defineInstrumentation` handlers.
A missing or invalid configuration leaves both unbound. Capture is then off.
`createCaptureAdapter` fails closed with `policy-unbound` when no reader is bound.
The API binds nothing because the API runs no agent work.

### PolicyPort

`readPolicy(scope, app)` reads one operator file, given by `CRM_INFEREVAL_CONFIG`.
The file is JSON. It is parsed once at startup with Zod in `packages/validation/src/infereval-capture-config.ts`.
It holds `mode` (`off`, `metadata` or `filtered`), `revision`, the scope allowlist and the sink limits.
The variable is documented in `.env.example`. The API does not read it, so `env.validation.ts` does not change.
The default is no file. No file means `off`.

InferOps stores `evaluation.capture` for inferCRM but inferCRM cannot read it (gap G5).
The file is the authority until InferOps exposes that read.

### SinkPort

Local and container installs use a filesystem spool: one private absolute directory from the same file.
The spool must match the format that `bun run infereval:collection inspect` reads in inferops.
Vercel functions have no durable filesystem. They need a remote sink (gap G4).
Until that sink exists, capture stays off on Vercel.

## Scope identity

| Contract field | inferCRM source | Mapping |
| --- | --- | --- |
| `central.company_id` | `INFERLAB_TENANT_ID` | Set by the InferOps provisioner. Absent means no capture: the source is unmapped and the collector refuses it. |
| `central.space_id` | `INFEROPS_SPACE_ID` | Set by the InferOps launcher. Absent means no Space in the source and no match in a Space allowlist. |
| `central.principal_id` | The InferOps user ID from the CRM `account` row with `providerId: "inferops"` and `accountId: "<issuer>|<user id>"` | Only for a session whose Eve principal is a CRM user (L8, L9, a manual run in L7). A CRM user with no InferOps account gives no principal. |
| No principal | Eve app principal `eve:app` (L2 to L7 scheduled work) | `central.principal_id` stays empty. `native.principal` is `eve:app`. |
| `central.mapping` | | Always `partial`. inferCRM verifies no central grant. |
| `central.admitted_scopes` | | Always empty |
| `source.app` | | `infercrm`, from the binding. Never from a request. |
| `source.runtime` | | `eve` |

The `CaptureScope` passed to the port is `{ tenantId, spaceId?, principal? }` built from the values above.
inferCRM has no `authorization.grantsVersion`, so the source has no grant basis.
inferCRM is single-workspace (`WORKSPACE_ID = "workspace"`). The CRM workspace is not a Space.

## Gaps

| # | Gap | Effect on inferCRM | Request to the package |
| --- | --- | --- | --- |
| G1 | `port.model` wraps an `invoke`. Eve invokes the model, and inferCRM sees only start and end callbacks. | M1 to M3 cannot use `port.model`. Each app that runs on a framework builds model events by hand. | An observe form: `modelStarted(session, request)` returns a handle with `completed(result)` and `failed(error)`. It emits the same events as `model`. |
| G2 | No tool call API | Each app builds `tool.*` events by hand. The event order drifts between apps. | `tool(session, call)` with `requested`, `dispatched`, `result`, `error` and `denied` |
| G3 | `operation` is `structured-draft`, `classification` or `embedding` | An agent step and a search-answer model (M5) have no operation | Add `agent-step` and `chat`, or accept a free string |
| G4 | No sink ships in the package | Each app writes its own filesystem sink, so the spool format drifts. Vercel has no sink. | Ship the filesystem sink (Node and Bun) and an HTTP ingest sink |
| G5 | No read of the effective `evaluation.capture` setting for a sibling app | inferCRM needs a local operator file as its policy | An InferOps endpoint, or a documented PolicyPort, for sibling apps |
| G6 | `CaptureSession` lives in memory. Eve resumes a turn in another invocation after durable suspension. | One logical run becomes several epochs. Sequence restarts in each. | Confirm that each resume opens a new epoch with `run.resumed`, and give the link to the prior seal for a caller that holds no session |
| G7 | No duplicate key. Eve hooks are at-least-once, and a retried step emits new event IDs. | Retries give duplicate observations | Accept a native idempotency key in `correlation`, or say that the reader dedupes on `native` |
| G8 | `centralCaptureSource` reads `BasisAuth`, which is the inferops `AuthContext` shape | Works with `{ tenantId, spaceId, principal }`. Nothing else applies. | None. Record that the shape is the contract. |
| G9 | The shared fixture | The conformance test needs the canonical event sequence for one fixed workload | The coordinator gives the fixture |

## Phase 2 plan

1. Add `@inferlab/infereval-capture` to `apps/agent/package.json` from GitHub Packages.
2. Add `packages/validation/src/infereval-capture-config.ts` and the `CRM_INFEREVAL_CONFIG` note in `.env.example`.
3. Add `apps/agent/agent/lib/infereval-config.ts` for the limits, after the `dispatch-config.ts` pattern.
4. Add `apps/agent/agent/instrumentation/infereval.ts`: bind both ports in `setup`, and map the Eve events in the table above.
5. Wrap M4 and M5 with `port.model`. Add the admission and terminal events in L2 to L10.
6. Add the conformance test: one fixed workload through the real Eve entrypoint with a fake model. Validate each event against `operational-event.v1` and compare the sequence to the shared fixture.
7. Delete bespoke capture. `main` has none. The coordinator decides about `calv-io-n/infereval-collection`.

## Coordinator decisions (2026-12-17)

- G1 to G7 go in the package. inferCRM adds no workaround for them.
- The PolicyPort is `staticPolicy` from `CRM_INFEREVAL_CONFIG`, default off. `remotePolicy` replaces it when the InferOps endpoint exists.
- Phase 2 builds on `main`. It ignores `calv-io-n/infereval-collection` and ports none of its changes.
- Scheduled work with no principal is recorded as an unmapped principal. No principal is invented.
