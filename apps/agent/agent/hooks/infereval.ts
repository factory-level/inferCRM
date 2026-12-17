import { defineHook } from "eve/hooks";
import {
	closeTurnRun,
	type InferevalSessionContext,
	rememberParent,
	turnRun,
	withRun,
} from "../lib/infereval";
import { INFEREVAL } from "../lib/infereval-config";

function observed(ctx: InferevalSessionContext, turnId: string) {
	return turnRun(ctx, turnId, "observed");
}

type TurnFailure = { code: string };

type ApprovalDecision = "approved" | "declined" | "expired" | "cancelled";

function decisionOf(outcome: string): ApprovalDecision | null {
	switch (outcome) {
		case "approved":
			return "approved";
		case "denied":
			return "declined";
		case "cancelled":
			return "cancelled";
		case "ignored":
			return "expired";
		default:
			return null;
	}
}

async function finish(
	ctx: InferevalSessionContext,
	turnId: string,
	status: string,
	payload?: TurnFailure,
	cancelled = false,
) {
	await withRun(observed(ctx, turnId), (run) => {
		if (cancelled) {
			run.emit("cancellation.observed", { scope: "turn" }, undefined, {
				key: "cancellation.observed",
			});
		}
		run.terminal(status, payload);
		run.seal();
	});
	closeTurnRun(ctx.session.id, turnId);
}

export default defineHook({
	events: {
		async "turn.started"(event, ctx) {
			await withRun(turnRun(ctx, event.data.turnId, "started"), (run) => {
				run.emit(
					"run.admitted",
					{ turn_sequence: event.data.sequence },
					undefined,
					{ key: "admitted" },
				);
			});
		},

		async "message.received"(event, ctx) {
			await withRun(observed(ctx, event.data.turnId), (run) => {
				run.emit("input.prepared", { message: event.data.message }, undefined, {
					key: `input:${event.data.sequence}`,
				});
			});
		},

		async "actions.requested"(event, ctx) {
			await withRun(observed(ctx, event.data.turnId), (run) => {
				for (const action of event.data.actions) {
					if (action.kind === "subagent-call") {
						rememberParent(
							action.callId,
							run.delegate(action.callId, {
								app: INFEREVAL.app,
								runtime: INFEREVAL.runtime,
							}),
						);
						continue;
					}
					const name =
						"toolName" in action
							? action.toolName
							: "name" in action
								? action.name
								: action.kind;
					run.tool.called(action.callId, name, action.input);
				}
			});
		},

		async "action.result"(event, ctx) {
			await withRun(observed(ctx, event.data.turnId), (run) => {
				const { result, status, error } = event.data;
				if (result.kind === "subagent-result") {
					run.emit(
						"delegation.result",
						{
							status,
							subagent: result.subagentName,
							output: result.output,
						},
						{ call_id: result.callId },
						{ key: `delegation.result:${result.callId}` },
					);
					return;
				}
				const name =
					"toolName" in result
						? result.toolName
						: (("name" in result ? result.name : undefined) ?? result.kind);
				if (status === "rejected") {
					run.tool.denied(
						result.callId,
						name,
						error?.message ?? "The call was rejected.",
					);
				} else if (status === "failed" || result.isError) {
					run.tool.error(result.callId, name, error ?? result.output);
				} else {
					run.tool.result(result.callId, name, result.output);
				}
			});
		},

		async "input.requested"(event, ctx) {
			await withRun(observed(ctx, event.data.turnId), (run, open) => {
				for (const request of event.data.requests) {
					open.inputs.set(request.requestId, {
						callId: request.action.callId,
						kind: request.kind,
					});
					if (request.kind === "tool-approval") {
						run.approval.requested(
							request.action.callId,
							request.action.toolName,
							request.action.input,
						);
						continue;
					}
					run.emit(
						"native.event",
						{
							type: "input.requested",
							input_kind: request.kind,
							prompt: request.prompt,
						},
						{ call_id: request.action.callId },
						{ key: `input.requested:${request.requestId}` },
					);
				}
			});
		},

		async "input.resolved"(event, ctx) {
			await withRun(observed(ctx, event.data.turnId), (run, open) => {
				for (const resolution of event.data.resolutions) {
					const input = open.inputs.get(resolution.requestId);
					const decision = decisionOf(resolution.outcome);
					if (input && resolution.kind === "tool-approval" && decision) {
						run.approval.answered(input.callId, decision);
						continue;
					}
					run.emit(
						"native.event",
						{
							type: "input.resolved",
							input_kind: resolution.kind,
							outcome: resolution.outcome,
						},
						input ? { call_id: input.callId } : undefined,
						{ key: `input.resolved:${resolution.requestId}` },
					);
				}
			});
		},

		async "turn.completed"(event, ctx) {
			await finish(ctx, event.data.turnId, "completed");
		},

		async "turn.failed"(event, ctx) {
			await finish(ctx, event.data.turnId, "failed", {
				code: event.data.code,
			});
		},

		async "turn.cancelled"(event, ctx) {
			await finish(ctx, event.data.turnId, "cancelled", undefined, true);
		},
	},
});
