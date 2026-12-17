import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type CapturePolicy,
	type CaptureScope,
	createCapture,
	staticPolicy,
} from "@inferlab/infereval-capture";
import {
	assertConformance,
	CANONICAL_WORKLOAD,
	canonicalModelScript,
	conformanceCollector,
} from "@inferlab/infereval-capture/conformance";
import type { OperationalEvent } from "@inferlab/infereval-capture/shared";
import { generateText, jsonSchema, stepCountIs, tool } from "ai";
import infereval from "../agent/hooks/infereval";
import {
	flushInfereval,
	installInfereval,
	observeDirectTask,
	observeNestedModel,
} from "../agent/lib/infereval";
import { readInferevalSettings } from "../agent/lib/infereval-config";
import {
	inferevalModelCapture,
	observedStep,
} from "../agent/lib/infereval-model";
import { stepReceipt, UNPRICED } from "../agent/lib/infereval-price";
import {
	perplexityCompletion,
	requestAnswer,
} from "../agent/lib/perplexity-api";
import { SUBSCRIPTION_PROVIDER } from "../agent/lib/subscription-model";

const COMPANY = "company-infereval-spec";
const SPACE = "space-infereval-spec";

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
					attributes: {},
					authenticator: "app",
					principalId: "eve:app",
					principalType: "runtime",
				},
				initiator: null,
			},
		},
	};
}

function install(
	policy?: (scope: CaptureScope, app: string) => Promise<CapturePolicy>,
) {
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
			policy:
				policy ??
				staticPolicy({
					revision: CANONICAL_WORKLOAD.id,
					apps: { infercrm: "filtered" },
				}),
		}),
		instance: { companyId: COMPANY, spaceId: SPACE },
		principalOf: async () => null,
	});
	return events;
}

function scriptedModel() {
	const script = canonicalModelScript();
	const { completion } = CANONICAL_WORKLOAD;
	const usage = {
		inputTokens: {
			total: completion.usage.input_tokens,
			noCache: completion.usage.input_tokens,
			cacheRead: completion.usage.cache_read_input_tokens,
			cacheWrite: completion.usage.cache_creation_input_tokens,
		},
		outputTokens: {
			total: completion.usage.output_tokens,
			text: completion.usage.output_tokens,
			reasoning: undefined,
		},
		raw: completion.usage,
	};
	return {
		specificationVersion: "v3" as const,
		provider: "gateway",
		modelId: CANONICAL_WORKLOAD.id,
		supportedUrls: {},
		async doGenerate() {
			const turn = script.next();
			return {
				content:
					turn.type === "tool-call"
						? [
								{
									type: "tool-call" as const,
									toolCallId: turn.toolCallId,
									toolName: turn.toolName,
									input: JSON.stringify(turn.input),
								},
							]
						: [{ type: "text" as const, text: turn.text }],
				finishReason: {
					unified:
						turn.type === "tool-call"
							? ("tool-calls" as const)
							: ("stop" as const),
					raw: undefined,
				},
				usage,
				response: { modelId: completion.answered.model },
				providerMetadata: {
					gateway: {
						cost: String(completion.price.amount_usd),
						routing: {
							finalProvider: completion.answered.provider,
							resolvedProviderApiModelId: completion.answered.model,
						},
					},
				},
				warnings: [],
			};
		},
		async doStream(): Promise<never> {
			throw new Error("The conformance model answers only doGenerate.");
		},
	};
}

async function runCanonicalTurn(sessionId: string) {
	const ctx = sessionContext(sessionId);
	const turnId = "turn-1";
	await hook["turn.started"]({ data: { turnId, sequence: 0 } }, ctx);
	await hook["message.received"](
		{ data: { turnId, sequence: 1, message: CANONICAL_WORKLOAD.prompt } },
		ctx,
	);
	const model = scriptedModel();
	const choose = observedStep(async () => ({
		model,
		modelContextWindowTokens: 64_000,
	}));
	let step = 0;
	const stepModel = async () =>
		(await choose({ data: { turnId, stepIndex: step++ } }, ctx)).model;
	const lookup = tool({
		description: CANONICAL_WORKLOAD.tool.description,
		inputSchema: jsonSchema<{ id: string }>(
			CANONICAL_WORKLOAD.tool.inputSchema as never,
		),
		execute: async () => CANONICAL_WORKLOAD.tool.result,
	});
	const first = await generateText({
		model: (await stepModel()) as never,
		tools: { [CANONICAL_WORKLOAD.tool.name]: lookup },
		prompt: CANONICAL_WORKLOAD.prompt,
		stopWhen: stepCountIs(1),
	});
	await hook["actions.requested"](
		{
			data: {
				turnId,
				sequence: 2,
				stepIndex: 0,
				actions: first.toolCalls.map((call) => ({
					kind: "tool-call",
					callId: call.toolCallId,
					toolName: call.toolName,
					input: call.input,
				})),
			},
		},
		ctx,
	);
	for (const result of first.toolResults) {
		await hook["action.result"](
			{
				data: {
					turnId,
					sequence: 3,
					stepIndex: 0,
					status: "completed",
					result: {
						kind: "tool-result",
						callId: result.toolCallId,
						toolName: result.toolName,
						output: result.output,
					},
				},
			},
			ctx,
		);
	}
	const second = await generateText({
		model: (await stepModel()) as never,
		tools: { [CANONICAL_WORKLOAD.tool.name]: lookup },
		messages: [
			{ role: "user", content: CANONICAL_WORKLOAD.prompt },
			...first.response.messages,
		],
		stopWhen: stepCountIs(1),
	});
	await hook["turn.completed"]({ data: { turnId, sequence: 4 } }, ctx);
	await flushInfereval();
	return second.text;
}

const realFetch = globalThis.fetch;

afterEach(() => {
	installInfereval(null);
	globalThis.fetch = realFetch;
	delete process.env.PERPLEXITY_API_KEY;
});

describe("InferEval capture settings", () => {
	const env = (values: Record<string, string>) => values;

	it("is off when the variable is unset", () => {
		expect(readInferevalSettings(env({}))).toEqual({
			on: false,
			reason: "unset",
		});
	});

	it("is off, with the reason, for an unreadable or invalid file", async () => {
		const directory = await mkdtemp(join(tmpdir(), "crm-infereval-"));
		try {
			const missing = readInferevalSettings(
				env({ CRM_INFEREVAL_CONFIG: join(directory, "missing.json") }),
			);
			expect(missing.on).toBe(false);
			expect(!missing.on && missing.reason).toStartWith("unreadable");

			const path = join(directory, "config.json");
			await writeFile(path, JSON.stringify({ enabled: true, mode: "all" }));
			const invalid = readInferevalSettings(
				env({ CRM_INFEREVAL_CONFIG: path, INFERLAB_TENANT_ID: COMPANY }),
			);
			expect(invalid.on).toBe(false);
			expect(!invalid.on && invalid.reason).toStartWith("invalid");
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it("needs enabled and a tenant, and defaults the limits", async () => {
		const directory = await mkdtemp(join(tmpdir(), "crm-infereval-"));
		try {
			const path = join(directory, "config.json");
			const config = {
				enabled: true,
				revision: "local-policy.v1",
				mode: "metadata",
				directory,
			};
			await writeFile(path, JSON.stringify({ ...config, enabled: false }));
			expect(
				readInferevalSettings(
					env({ CRM_INFEREVAL_CONFIG: path, INFERLAB_TENANT_ID: COMPANY }),
				),
			).toEqual({ on: false, reason: "disabled" });

			await writeFile(path, JSON.stringify(config));
			expect(
				readInferevalSettings(env({ CRM_INFEREVAL_CONFIG: path })),
			).toEqual({ on: false, reason: "no INFERLAB_TENANT_ID" });

			const on = readInferevalSettings(
				env({
					CRM_INFEREVAL_CONFIG: path,
					INFERLAB_TENANT_ID: COMPANY,
					INFEROPS_SPACE_ID: SPACE,
				}),
			);
			expect(on.on).toBe(true);
			if (!on.on) return;
			expect(on.instance).toEqual({ companyId: COMPANY, spaceId: SPACE });
			expect(on.config.maxQueue).toBeGreaterThan(0);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
});

describe("InferEval price receipts", () => {
	it("bills a gateway step at the gateway's reported cost", () => {
		expect(stepReceipt("gateway", { gateway: { cost: "0.0042" } })).toEqual({
			amount_usd: 0.0042,
			source: "provider",
			billing: "billed",
		});
	});

	it("records the subscription as a plan with no per-call price", () => {
		expect(stepReceipt(SUBSCRIPTION_PROVIDER, undefined)).toEqual({
			amount_usd: null,
			source: "unavailable",
			billing: "plan_estimate",
		});
	});

	it("records no price when the gateway reports no usable cost", () => {
		expect(stepReceipt("gateway", undefined)).toEqual(UNPRICED);
		expect(stepReceipt("gateway", { gateway: { cost: "n/a" } })).toEqual(
			UNPRICED,
		);
	});
});

describe("InferEval capture mapping", () => {
	it("records the canonical workload in the canonical sequence", async () => {
		const events = install();
		const answer = await runCanonicalTurn("session-canonical");

		expect(answer).toBe(CANONICAL_WORKLOAD.answer);
		const result = assertConformance(events, { profile: "agent" });
		expect(result.app).toBe("infercrm");
		expect(result.runtime).toBe("eve");
		expect(result.entrypoint).toBe("crm.chat");
		expect(result.kinds).toContain("run.admitted");
		expect(result.kinds).toContain("input.prepared");
		expect(result.cost).toEqual({
			usage: "reported",
			price_source: "provider",
		});
		const responses = events.filter((event) => event.kind === "model.response");
		expect(responses).toHaveLength(2);
		for (const response of responses) {
			expect(response.payload).toMatchObject({
				answered_provider: CANONICAL_WORKLOAD.completion.answered.provider,
				answered_model: CANONICAL_WORKLOAD.completion.answered.model,
				price: {
					amount_usd: CANONICAL_WORKLOAD.completion.price.amount_usd,
					source: "provider",
					billing: "billed",
				},
				usage_observation: {
					status: "reported",
					input_units: 12,
					output_units: 8,
					cache_read_units: 4,
					cache_write_units: 6,
					cache_write_1h_units: 4,
				},
			});
		}
		const request = events.find((event) => event.kind === "model.request");
		expect(request?.payload).toMatchObject({
			requested_provider: "gateway",
			requested_model: CANONICAL_WORKLOAD.id,
		});
		const catalog = events.find((event) => event.kind === "catalog.offered");
		expect(catalog?.payload.bound).toMatchObject({
			truncated: false,
			schemas: "included",
		});
		expect(catalog?.payload.tools).toEqual([
			expect.objectContaining({
				name: CANONICAL_WORKLOAD.tool.name,
				input_schema_digest: expect.any(String),
				input_schema: expect.anything(),
			}),
		]);
	});

	it("records each hook observation once when Eve delivers it twice", async () => {
		const events = install();
		const ctx = sessionContext("session-twice");
		const requested = {
			data: {
				turnId: "turn-1",
				sequence: 2,
				stepIndex: 0,
				actions: [
					{
						kind: "tool-call",
						callId: "call-1",
						toolName: "search_crm",
						input: { query: "Acme" },
					},
				],
			},
		};
		await hook["turn.started"](
			{ data: { turnId: "turn-1", sequence: 0 } },
			ctx,
		);
		await hook["actions.requested"](requested, ctx);
		await hook["actions.requested"](requested, ctx);
		await hook["turn.completed"](
			{ data: { turnId: "turn-1", sequence: 3 } },
			ctx,
		);
		await flushInfereval();

		expect(
			events.filter((event) => event.kind === "tool.requested"),
		).toHaveLength(1);
	});

	it("records approvals by call id and a rejected call as denied", async () => {
		const events = install();
		const ctx = sessionContext("session-approval");
		const turnId = "turn-1";
		const action = {
			kind: "tool-call",
			callId: "call-write",
			toolName: "set_field_value",
			input: { field: "stage" },
		};
		await hook["turn.started"]({ data: { turnId, sequence: 0 } }, ctx);
		await hook["actions.requested"](
			{ data: { turnId, sequence: 1, stepIndex: 0, actions: [action] } },
			ctx,
		);
		await hook["input.requested"](
			{
				data: {
					turnId,
					sequence: 2,
					stepIndex: 0,
					requests: [
						{
							kind: "tool-approval",
							requestId: "request-1",
							prompt: "Change the stage?",
							action,
						},
					],
				},
			},
			ctx,
		);
		await hook["input.resolved"](
			{
				data: {
					turnId,
					sequence: 3,
					stepIndex: 0,
					resolutions: [
						{
							kind: "tool-approval",
							requestId: "request-1",
							outcome: "denied",
						},
					],
				},
			},
			ctx,
		);
		await hook["action.result"](
			{
				data: {
					turnId,
					sequence: 4,
					stepIndex: 0,
					status: "rejected",
					error: { message: "The rep declined." },
					result: {
						kind: "tool-result",
						callId: action.callId,
						toolName: action.toolName,
						output: null,
					},
				},
			},
			ctx,
		);
		await hook["turn.completed"]({ data: { turnId, sequence: 5 } }, ctx);
		await flushInfereval();

		const byKind = (kind: OperationalEvent["kind"]) =>
			events.filter((event) => event.kind === kind);
		expect(byKind("approval.requested")[0]?.correlation.call_id).toBe(
			action.callId,
		);
		expect(byKind("approval.decided")[0]?.correlation.call_id).toBe(
			action.callId,
		);
		expect(byKind("tool.denied")[0]?.correlation.call_id).toBe(action.callId);
		expect(byKind("approval.decided")[0]?.payload).toMatchObject({
			decision: "declined",
			decided_by: { kind: "principal" },
		});
		expect(byKind("tool.result")).toHaveLength(0);
	});

	it("records a subagent result and a cancelled turn through the canonical methods", async () => {
		const events = install();
		const ctx = sessionContext("session-delegation");
		const turnId = "turn-1";
		const call = {
			kind: "subagent-call",
			callId: "call-runner",
			subagentName: "agent_runner",
			input: { task: "Summarize the week" },
		};
		await hook["turn.started"]({ data: { turnId, sequence: 0 } }, ctx);
		await hook["actions.requested"](
			{ data: { turnId, sequence: 1, stepIndex: 0, actions: [call] } },
			ctx,
		);
		const result = {
			data: {
				turnId,
				sequence: 2,
				stepIndex: 0,
				status: "completed",
				result: {
					kind: "subagent-result",
					callId: call.callId,
					subagentName: call.subagentName,
					output: "Done.",
				},
			},
		};
		await hook["action.result"](result, ctx);
		await hook["action.result"](result, ctx);
		await hook["turn.cancelled"]({ data: { turnId, sequence: 3 } }, ctx);
		await flushInfereval();

		const byKind = (kind: OperationalEvent["kind"]) =>
			events.filter((event) => event.kind === kind);
		expect(byKind("delegation.result")).toHaveLength(1);
		expect(byKind("delegation.result")[0]?.correlation.call_id).toBe(
			call.callId,
		);
		expect(byKind("delegation.result")[0]?.payload).toMatchObject({
			status: "completed",
			child_capture: "unverified",
		});
		expect(byKind("cancellation.observed")[0]?.payload.status).toBe(
			"turn_cancelled",
		);
		expect(byKind("run.terminal")[0]?.payload.status).toBe("cancelled");
	});

	it("records a nested research model call on the session's open run", async () => {
		const events = install();
		const ctx = sessionContext("session-nested");
		await hook["turn.started"](
			{ data: { turnId: "turn-1", sequence: 0 } },
			ctx,
		);
		process.env.PERPLEXITY_API_KEY = "pplx-infereval-spec";
		const answered = (cost: { total_cost: number } | undefined) =>
			Response.json({
				model: "sonar",
				usage: { prompt_tokens: 21, completion_tokens: 9, cost },
				choices: [{ message: { content: CANONICAL_WORKLOAD.answer } }],
			});
		const replies = [answered({ total_cost: 0.0051 }), answered(undefined)];
		globalThis.fetch = Object.assign(
			async () => replies.shift() ?? Response.json({}),
			{ preconnect: realFetch.preconnect },
		);
		const call = {
			requested: { provider: "perplexity", model: "sonar" },
			invoke: () => requestAnswer(CANONICAL_WORKLOAD.prompt, {}),
			completion: perplexityCompletion,
		};
		const request = {
			provider: "perplexity",
			question: CANONICAL_WORKLOAD.prompt,
		};
		const priced = await observeNestedModel(
			"session-nested",
			"chat",
			request,
			call,
		);
		const unpriced = await observeNestedModel(
			"session-nested",
			"chat",
			request,
			call,
		);
		await hook["turn.completed"](
			{ data: { turnId: "turn-1", sequence: 1 } },
			ctx,
		);
		await flushInfereval();

		expect(priced.outcome).toEqual({
			ok: true,
			data: { text: CANONICAL_WORKLOAD.answer, citations: [] },
		});
		expect(unpriced.outcome.ok).toBe(true);
		const requests = events.filter((event) => event.kind === "model.request");
		expect(requests[0]?.payload).toMatchObject({
			operation: "chat",
			requested_provider: "perplexity",
			requested_model: "sonar",
		});
		const responses = events.filter((event) => event.kind === "model.response");
		expect(responses.map((event) => event.payload.price)).toEqual([
			{ amount_usd: 0.0051, source: "provider", billing: "billed" },
			{ amount_usd: null, source: "unavailable" },
		]);
		expect(responses[0]?.payload).toMatchObject({
			answered_provider: "perplexity",
			answered_model: "sonar",
			usage_observation: {
				status: "reported",
				input_units: 21,
				output_units: 9,
			},
		});
	});

	it("records a direct task attempt with one terminal", async () => {
		const events = install();
		const outcome = await observeDirectTask(
			{ id: "task-1", kind: "brand", attempts: 2, reason: "company.created" },
			async () => "stored",
		);
		await flushInfereval();

		expect(outcome).toBe("stored");
		expect(events.map((event) => event.kind)).toEqual([
			"run.admitted",
			"run.terminal",
			"capture.seal",
		]);
		expect(events[0]?.run_id).toBe("task-1:2");
		expect(events[0]?.episode_id).toBe("task-1");
	});
});

describe("InferEval capture stays off and fails closed", () => {
	it("changes nothing when capture is not configured", async () => {
		installInfereval(null);

		expect(inferevalModelCapture()).toBe(false);
		expect(
			await observeDirectTask(
				{ id: "task-off", kind: "brand", attempts: 1, reason: "test" },
				async () => "ran",
			),
		).toBe("ran");
		await hook["turn.started"](
			{ data: { turnId: "turn-1", sequence: 0 } },
			sessionContext("session-off"),
		);
	});

	it("records nothing when the policy read fails, and the work still runs", async () => {
		const events = install(async () => {
			throw new Error("policy store unavailable");
		});
		const answer = await runCanonicalTurn("session-policy-error");

		expect(answer).toBe(CANONICAL_WORKLOAD.answer);
		expect(events).toHaveLength(0);
	});

	it("records nothing for a policy that answers off", async () => {
		const events = install(async () => ({ mode: "off", revision: "off.v1" }));
		await runCanonicalTurn("session-policy-off");

		expect(events).toHaveLength(0);
	});

	it("keeps a business error when the observed work fails", async () => {
		const events = install();
		await expect(
			observeDirectTask(
				{ id: "task-fail", kind: "portrait", attempts: 1, reason: "test" },
				async () => {
					throw new Error("vendor down");
				},
			),
		).rejects.toThrow("vendor down");
		await flushInfereval();

		const terminal = events.find((event) => event.kind === "run.terminal");
		expect(terminal?.payload.status).toBe("failed");
	});
});
