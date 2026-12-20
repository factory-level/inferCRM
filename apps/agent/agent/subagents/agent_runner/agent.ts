import { db } from "@crm/db";
import { DEFAULT_AGENT_MODEL } from "@crm/db/settings";
import { defineAgent, defineDynamic } from "eve";
import type { InferevalSessionContext } from "../../lib/infereval";
import {
	gatewayChoice,
	inferevalModelCapture,
	observedStep,
} from "../../lib/infereval-model";
import { attribute, purposeOf } from "../../lib/session-purpose";
import {
	hasSubscriptionModel,
	subscriptionSelection,
} from "../../lib/subscription-model";

type RunnerContext = Parameters<typeof purposeOf>[0] & InferevalSessionContext;

const DEFAULT_SELECTION = {
	model: DEFAULT_AGENT_MODEL.id,
	modelContextWindowTokens: DEFAULT_AGENT_MODEL.contextWindowTokens,
};

async function runnerVersion(ctx: Parameters<typeof purposeOf>[0]) {
	const runId =
		purposeOf(ctx) === "team-agent" ? attribute(ctx, "runId") : null;
	if (!runId) return null;
	const run = await db.agentRun.findUnique({
		where: { id: runId },
		select: {
			version: {
				select: { modelId: true, modelContextWindowTokens: true },
			},
		},
	});
	return run?.version ?? null;
}

async function runnerModelId(ctx: Parameters<typeof purposeOf>[0]) {
	return (await runnerVersion(ctx))?.modelId;
}

async function runnerSelection(ctx: Parameters<typeof purposeOf>[0]) {
	const version = await runnerVersion(ctx);
	return version
		? {
				model: version.modelId,
				modelContextWindowTokens: version.modelContextWindowTokens,
			}
		: DEFAULT_SELECTION;
}

export default defineAgent({
	description:
		"Execute one immutable deployed CRM agent version and persist its result and every side effect.",
	model: defineDynamic({
		events: inferevalModelCapture()
			? {
					"step.started": observedStep(async (ctx: RunnerContext) =>
						hasSubscriptionModel()
							? subscriptionSelection(await runnerModelId(ctx))
							: gatewayChoice(await runnerSelection(ctx)),
					),
				}
			: hasSubscriptionModel()
				? {
						"step.started": async (_event, ctx) =>
							subscriptionSelection(await runnerModelId(ctx)),
					}
				: { "session.started": async (_event, ctx) => runnerSelection(ctx) },
	}),
	limits: {
		maxInputTokensPerSession: 500_000,
		maxOutputTokensPerSession: 40_000,
		sessionTimeoutMs: 24 * 60 * 60 * 1000,
	},
});
