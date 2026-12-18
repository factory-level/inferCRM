import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { createCapture, staticPolicy } from "@inferlab/infereval-capture";
import { conformanceCollector } from "@inferlab/infereval-capture/conformance";
import infereval from "../agent/hooks/infereval";
import { flushInfereval, installInfereval } from "../agent/lib/infereval";
import { actionCapture } from "../agent/lib/infereval-actions";
import {
	createRunActivity,
	postRunSlackMessage,
} from "../agent/lib/run-runtime";

const COMPANY = "company-infereval-actions";
const SPACE = "space-infereval-actions";
const TURN = "turn-1";
const suffix = crypto.randomUUID();
const userId = `infereval-actions-user-${suffix}`;
const realFetch = globalThis.fetch;
let agentId = "";
let companyId = "";
let runId = "";

type Handler = (
	event: { data: object },
	ctx: ReturnType<typeof sessionContext>,
) => Promise<void>;
const hook = infereval.events as unknown as Record<string, Handler>;

function sessionContext(sessionId: string) {
	return {
		session: {
			id: sessionId,
			auth: {
				current: {
					attributes: { purpose: "team-agent", runId },
					authenticator: "app",
					principalId: "eve:app",
					principalType: "runtime",
				},
				initiator: null,
			},
		},
	};
}

async function openTurn(sessionId: string) {
	const { collector, events } = conformanceCollector({
		app: "infercrm",
		company_id: COMPANY,
		space_id: SPACE,
	});
	installInfereval({
		capture: createCapture({
			app: "infercrm",
			runtime: "eve",
			collector,
			policy: staticPolicy({
				revision: "infereval-actions",
				apps: { infercrm: "filtered" },
			}),
		}),
		instance: { companyId: COMPANY, spaceId: SPACE },
		principalOf: async () => null,
	});
	await hook["turn.started"](
		{ data: { turnId: TURN, sequence: 0 } },
		sessionContext(sessionId),
	);
	return events;
}

function slackAnswers(answer: (method: string) => Promise<Response>) {
	globalThis.fetch = Object.assign(
		async (url: string | URL | Request) =>
			answer(String(url).replace("https://slack.com/api/", "")),
		{ preconnect: realFetch.preconnect },
	);
}

type SlackReply = {
	ok: boolean;
	error?: string;
	channel?: string;
	ts?: string;
};

function slackReply(body: SlackReply) {
	return Promise.resolve(Response.json(body));
}

function postSlack(sessionId: string, callId: string) {
	return postRunSlackMessage(
		runId,
		callId,
		{ text: "Weekly pipeline summary" },
		undefined,
		actionCapture(sessionId, callId, "post_slack_message"),
	);
}

async function actionIdOf(callId: string) {
	const action = await db.agentAction.findUniqueOrThrow({
		where: { idempotencyKey: `${runId}:${callId}` },
		select: { id: true },
	});
	return action.id;
}

beforeAll(async () => {
	await db.user.create({
		data: {
			id: userId,
			name: "InferEval Actions Test",
			email: `${userId}@example.test`,
		},
	});
	await db.account.create({
		data: {
			id: `slack-${suffix}`,
			accountId: `slack-${suffix}`,
			providerId: "slack",
			userId,
			accessToken: "xoxb-infereval-actions",
		},
	});
	const company = await db.company.create({
		data: { name: "InferEval Actions", domain: `actions-${suffix}.test` },
		select: { id: true },
	});
	companyId = company.id;
	const agent = await db.agentDefinition.create({
		data: { name: "InferEval actions", status: "LIVE", createdById: userId },
		select: { id: true },
	});
	agentId = agent.id;
	const version = await db.agentVersion.create({
		data: {
			agentId,
			number: 1,
			status: "DEPLOYED",
			instructions: "Post one summary and write one note.",
			manifest: {
				triggers: [
					{
						type: "SCHEDULE",
						name: "Every hour",
						summary: "Run every hour",
						config: {
							nextRunAt: new Date().toISOString(),
							intervalMinutes: 60,
						},
					},
				],
				dataScope: {
					mode: "SELECTED",
					summary: "One company",
					resources: [
						{ kind: "company", id: companyId, label: "InferEval Actions" },
						{ kind: "integration", id: "slack:workspace", label: "Slack" },
					],
				},
				actions: [
					{
						type: "crm.activity.create",
						provider: "crm",
						summary: "Create a CRM note",
						activityTypes: ["NOTE"],
					},
					{
						type: "slack.message.post",
						provider: "slack",
						summary: "Post the summary",
						destination: {
							kind: "channel",
							resolution: "chosen",
							id: "C0INFEREVAL",
							label: "#pipeline",
						},
					},
				],
			},
			modelId: "test/model",
			sandboxPolicy: {},
			createdById: userId,
			approvedAt: new Date(),
			deployedAt: new Date(),
		},
		select: { id: true },
	});
	await db.agentDefinition.update({
		where: { id: agentId },
		data: { currentVersionId: version.id },
	});
	const run = await db.agentRun.create({
		data: {
			agentId,
			versionId: version.id,
			triggerType: "MANUAL",
			status: "RUNNING",
			startedAt: new Date(),
			idempotencyKey: `infereval-actions-run-${suffix}`,
			correlationId: crypto.randomUUID(),
		},
		select: { id: true },
	});
	runId = run.id;
});

afterEach(() => {
	globalThis.fetch = realFetch;
	installInfereval(null);
});

afterAll(async () => {
	if (agentId) {
		await db.agentAction.deleteMany({ where: { agentId } });
		await db.activity.deleteMany({
			where: { meta: { path: ["agentId"], equals: agentId } },
		});
		await db.agentAuditEvent.deleteMany({ where: { agentId } });
		await db.agentRunEvent.deleteMany({ where: { run: { agentId } } });
		await db.agentRun.deleteMany({ where: { agentId } });
		await db.agentDefinition.updateMany({
			where: { id: agentId },
			data: { currentVersionId: null },
		});
		await db.agentVersion.deleteMany({ where: { agentId } });
		await db.agentDefinition.deleteMany({ where: { id: agentId } });
	}
	if (companyId) await db.company.deleteMany({ where: { id: companyId } });
	await db.user.deleteMany({ where: { id: userId } });
});

describe("InferEval action outcomes", () => {
	it("records a committed CRM activity by its action id", async () => {
		const sessionId = `session-activity-${suffix}`;
		const events = await openTurn(sessionId);
		const result = await createRunActivity(
			runId,
			"call-activity",
			{
				type: "NOTE",
				targetKind: "company",
				targetId: companyId,
				subject: "Weekly review",
			},
			actionCapture(sessionId, "call-activity", "create_crm_activity"),
		);
		await flushInfereval();

		const committed = events.filter(
			(event) => event.kind === "action.committed",
		);
		expect(committed).toHaveLength(1);
		expect(committed[0]?.correlation).toMatchObject({
			action_id: result.actionId,
			call_id: "call-activity",
			origin_call_id: "call-activity",
			origin_run_id: `${sessionId}:${TURN}`,
		});
		expect(committed[0]?.payload.name).toBe("crm.activity.create");
	});

	it("records a delivered Slack message as committed", async () => {
		const sessionId = `session-slack-${suffix}`;
		const events = await openTurn(sessionId);
		slackAnswers(() =>
			slackReply({ ok: true, channel: "C0INFEREVAL", ts: "1.1" }),
		);
		const result = await postSlack(sessionId, "call-slack");
		await flushInfereval();

		const committed = events.find((event) => event.kind === "action.committed");
		expect(committed?.correlation.action_id).toBe(result.actionId);
		expect(committed?.payload.name).toBe("slack.message.post");
	});

	it("commits a delivery confirmed after the claim ended to the original run", async () => {
		const sessionId = `session-late-${suffix}`;
		const callId = "call-late";
		const events = await openTurn(sessionId);
		slackAnswers(async (method) => {
			if (method === "chat.postMessage") {
				await db.agentAction.updateMany({
					where: { idempotencyKey: `${runId}:${callId}` },
					data: { status: "FAILED", errorCode: "LEASE_EXPIRED" },
				});
			}
			return slackReply({ ok: true, channel: "C0INFEREVAL", ts: "1.2" });
		});

		await expect(postSlack(sessionId, callId)).rejects.toThrow(
			"This agent run stopped while Slack was accepting the message.",
		);
		await flushInfereval();

		const actionId = await actionIdOf(callId);
		const committed = events.filter(
			(event) => event.kind === "action.committed",
		);
		expect(committed).toHaveLength(1);
		expect(committed[0]?.run_id).toBe(`${sessionId}:${TURN}`);
		expect(committed[0]?.correlation).toMatchObject({
			action_id: actionId,
			origin_run_id: `${sessionId}:${TURN}`,
			origin_call_id: callId,
		});
		expect(new Set(events.map((event) => event.run_id))).toEqual(
			new Set([`${sessionId}:${TURN}`]),
		);
	});

	it("records a post that Slack never confirmed as unknown", async () => {
		const sessionId = `session-unknown-${suffix}`;
		const callId = "call-unknown";
		const events = await openTurn(sessionId);
		slackAnswers(() => Promise.reject(new TypeError("fetch failed")));

		await expect(postSlack(sessionId, callId)).rejects.toThrow("fetch failed");
		await flushInfereval();

		const unknown = events.find((event) => event.kind === "action.unknown");
		expect(unknown?.correlation).toMatchObject({
			action_id: await actionIdOf(callId),
			origin_call_id: callId,
		});
		expect(unknown?.payload.reason).toBe("slack_delivery_unconfirmed");
		expect(events.some((event) => event.kind === "action.committed")).toBe(
			false,
		);
	});

	it("records a Slack rejection as one linked tool error when the hook also reports it", async () => {
		const sessionId = `session-rejected-${suffix}`;
		const callId = "call-rejected";
		const events = await openTurn(sessionId);
		slackAnswers(() => slackReply({ ok: false, error: "channel_not_found" }));

		await expect(postSlack(sessionId, callId)).rejects.toThrow(
			"Slack rejected the message (channel_not_found).",
		);
		await hook["action.result"](
			{
				data: {
					turnId: TURN,
					status: "failed",
					error: { message: "Slack rejected the message (channel_not_found)." },
					result: {
						kind: "tool-result",
						callId,
						toolName: "post_slack_message",
						output: null,
						isError: true,
					},
				},
			},
			sessionContext(sessionId),
		);
		await flushInfereval();

		const errors = events.filter((event) => event.kind === "tool.error");
		expect(errors).toHaveLength(1);
		expect(errors[0]?.correlation).toMatchObject({
			call_id: callId,
			action_id: await actionIdOf(callId),
			origin_call_id: callId,
		});
		expect(events.some((event) => event.kind === "action.unknown")).toBe(false);
	});

	it("records a permission refusal as a linked denial and drops the hook's error", async () => {
		const sessionId = `session-denied-${suffix}`;
		const callId = "call-denied";
		const events = await openTurn(sessionId);
		slackAnswers(() => slackReply({ ok: false, error: "missing_scope" }));

		await expect(postSlack(sessionId, callId)).rejects.toThrow(
			"additional permission",
		);
		await hook["action.result"](
			{
				data: {
					turnId: TURN,
					status: "failed",
					error: { message: "Slack needs an additional permission." },
					result: {
						kind: "tool-result",
						callId,
						toolName: "post_slack_message",
						output: null,
						isError: true,
					},
				},
			},
			sessionContext(sessionId),
		);
		await flushInfereval();

		const denied = events.filter((event) => event.kind === "tool.denied");
		expect(denied).toHaveLength(1);
		expect(denied[0]?.correlation.action_id).toBe(await actionIdOf(callId));
		expect(events.some((event) => event.kind === "tool.error")).toBe(false);
	});

	it("records nothing when capture is off", async () => {
		installInfereval(null);
		slackAnswers(() =>
			slackReply({ ok: true, channel: "C0INFEREVAL", ts: "1.3" }),
		);
		const result = await postRunSlackMessage(
			runId,
			"call-off",
			{ text: "Weekly pipeline summary" },
			undefined,
			actionCapture(`session-off-${suffix}`, "call-off", "post_slack_message"),
		);
		expect(result.replayed).toBe(false);
	});
});
