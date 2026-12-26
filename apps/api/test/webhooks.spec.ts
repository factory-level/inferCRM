import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { db } from "@crm/db";
import { DEFAULT_PIPELINE_ID, DEFAULT_STAGE_IDS } from "@crm/db/pipeline";
import { parseInferopsWebhookPayload } from "@crm/validation/inferops-webhook";
import type { ConfigService } from "@nestjs/config";
import {
	AgentTriggerService,
	type CrmEventInput,
} from "../src/agent/agent-trigger.service";
import { withInferopsAuthority } from "../src/auth/inferops-authority";
import type { EnvironmentVariables } from "../src/config/env.validation";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import { DealsService } from "../src/deals/deals.service";
import { FieldsService } from "../src/fields/fields.service";
import {
	WebhookOutboxService,
	webhookPayloadFor,
} from "../src/webhooks/webhook-outbox.service";
import { signWebhook } from "../src/webhooks/webhook-signature";
import { retryDelayMs, WEBHOOKS } from "../src/webhooks/webhooks-config";

const SECRET = "whsec_test_0123456789abcdef0123456789abcdef";
const suffix = crypto.randomUUID();
const ownerId = `webhook-owner-${suffix}`;
const recorded: string[] = [];
const dealIds: string[] = [];
let companyId = "";
let previousBridgeSecret: string | undefined;

type Received = { headers: Headers; body: string };

function configWith(
	vars: Partial<EnvironmentVariables>,
): ConfigService<EnvironmentVariables, true> {
	return {
		get: (key: keyof EnvironmentVariables) => vars[key],
	} as unknown as ConfigService<EnvironmentVariables, true>;
}

function receiver(status: number) {
	const received: Received[] = [];
	const server = Bun.serve({
		port: 0,
		async fetch(request) {
			received.push({ headers: request.headers, body: await request.text() });
			return new Response(null, { status });
		},
	});
	return {
		received,
		url: `http://127.0.0.1:${server.port}/inferops/crm-webhook`,
		stop: () => server.stop(true),
	};
}

function outboxFor(url: string) {
	return new WebhookOutboxService(
		db,
		configWith({ INFEROPS_WEBHOOK_URL: url, INFEROPS_WEBHOOK_SECRET: SECRET }),
	);
}

function dealCreated(dealId: string): CrmEventInput {
	return {
		type: "deal.created",
		record: { kind: "deal", id: dealId },
		occurredAt: new Date("2026-12-06T12:00:00.000Z"),
		data: {
			companyId: "company",
			revision: 1,
			stageId: DEFAULT_STAGE_IDS.demoBooked,
			pipelineId: DEFAULT_PIPELINE_ID,
			outcome: "OPEN",
		},
	};
}

async function recordOne(outbox: WebhookOutboxService, input: CrmEventInput) {
	const ids = await db.$transaction((tx) => outbox.record(tx, [input]));
	recorded.push(...ids);
	return ids;
}

async function deliveriesFor(dealId: string) {
	return db.webhookDelivery.findMany({
		where: { payload: { path: ["data", "dealId"], equals: dealId } },
		orderBy: { createdAt: "asc" },
	});
}

async function settled(dealId: string, count: number) {
	for (let attempt = 0; attempt < 50; attempt++) {
		const rows = await deliveriesFor(dealId);
		if (
			rows.length === count &&
			rows.every((row) => row.status === "DELIVERED" || row.status === "FAILED")
		) {
			return rows;
		}
		await Bun.sleep(100);
	}
	return deliveriesFor(dealId);
}

beforeAll(async () => {
	previousBridgeSecret = process.env.AGENT_BRIDGE_SECRET;
	delete process.env.AGENT_BRIDGE_SECRET;
	await db.user.create({
		data: {
			id: ownerId,
			name: "Webhook Test Owner",
			email: `${ownerId}@example.test`,
		},
	});
	const company = await db.company.create({
		data: { name: `Webhook company ${suffix}` },
		select: { id: true },
	});
	companyId = company.id;
});

afterAll(async () => {
	const fromDeals = await db.webhookDelivery.findMany({
		where: {
			OR: dealIds.map((id) => ({
				payload: { path: ["data", "dealId"], equals: id },
			})),
		},
		select: { id: true },
	});
	await db.webhookDelivery.deleteMany({
		where: { id: { in: [...recorded, ...fromDeals.map((row) => row.id)] } },
	});
	await db.agentTask.deleteMany({ where: { dealId: { in: dealIds } } });
	await db.activity.deleteMany({ where: { dealId: { in: dealIds } } });
	await db.deal.deleteMany({ where: { id: { in: dealIds } } });
	await db.company.deleteMany({ where: { id: companyId } });
	await db.user.deleteMany({ where: { id: ownerId } });
	if (previousBridgeSecret === undefined) {
		delete process.env.AGENT_BRIDGE_SECRET;
	} else {
		process.env.AGENT_BRIDGE_SECRET = previousBridgeSecret;
	}
});

describe("InferOps webhook signature", () => {
	it("signs the timestamp and the raw body with HMAC-SHA256", () => {
		expect(signWebhook(SECRET, 1767225600, '{"hello":"world"}')).toBe(
			"v1=6577a48afab9d94438fedc851b24f74a1c95e9f8d09126b1dc7bcc5fa9c4b47e",
		);
	});

	it("changes when one byte of the body changes", () => {
		expect(signWebhook(SECRET, 1767225600, '{"hello":"world!"}')).not.toBe(
			signWebhook(SECRET, 1767225600, '{"hello":"world"}'),
		);
	});
});

describe("InferOps webhook back-off", () => {
	it("doubles from the base delay and stops at the cap", () => {
		const { baseMs, maxMs } = WEBHOOKS.backoff;
		expect(retryDelayMs(1)).toBe(baseMs);
		expect(retryDelayMs(2)).toBe(baseMs * 2);
		expect(retryDelayMs(3)).toBe(baseMs * 4);
		expect(retryDelayMs(40)).toBe(maxMs);
	});
});

describe("InferOps webhook payload", () => {
	it("maps a stage change to the wire contract", () => {
		const payload = webhookPayloadFor(
			{
				type: "deal.stage.changed",
				record: { kind: "deal", id: "deal-1" },
				occurredAt: new Date("2026-12-06T12:00:00.000Z"),
				data: {
					companyId: "company-1",
					revision: 3,
					from: DEFAULT_STAGE_IDS.contractSent,
					to: DEFAULT_STAGE_IDS.closedLost,
					pipelineId: DEFAULT_PIPELINE_ID,
					outcome: "LOST",
				},
			},
			"7d3c2f4e-2b1a-4c6d-8e9f-0a1b2c3d4e5f",
		);
		expect(payload).toEqual({
			id: "7d3c2f4e-2b1a-4c6d-8e9f-0a1b2c3d4e5f",
			type: "deal.stage_changed",
			occurredAt: "2026-12-06T12:00:00.000Z",
			data: {
				dealId: "deal-1",
				dealRevision: 3,
				pipelineId: DEFAULT_PIPELINE_ID,
				stageId: DEFAULT_STAGE_IDS.closedLost,
				outcome: "lost",
				previousStageId: DEFAULT_STAGE_IDS.contractSent,
			},
		});
	});

	it("sends nothing for events outside the contract", () => {
		expect(
			webhookPayloadFor(
				{
					type: "deal.closed",
					record: { kind: "deal", id: "deal-1" },
					occurredAt: new Date(),
					data: {},
				},
				"7d3c2f4e-2b1a-4c6d-8e9f-0a1b2c3d4e5f",
			),
		).toBeNull();
	});
});

describe("InferOps webhook without configuration", () => {
	it("records nothing, sends nothing and does not throw", async () => {
		const dealId = `webhook-off-${suffix}`;
		const outbox = new WebhookOutboxService(db, configWith({}));
		expect(outbox.enabled).toBe(false);
		expect(await recordOne(outbox, dealCreated(dealId))).toEqual([]);
		expect(await deliveriesFor(dealId)).toEqual([]);
		expect(await outbox.deliverDue()).toEqual({
			attempted: 0,
			delivered: 0,
			retrying: 0,
			failed: 0,
			superseded: 0,
		});
	});

	it("stays off when only the URL is set", async () => {
		const dealId = `webhook-half-${suffix}`;
		const outbox = new WebhookOutboxService(
			db,
			configWith({ INFEROPS_WEBHOOK_URL: "https://inferops.example.test/x" }),
		);
		expect(outbox.enabled).toBe(false);
		expect(await recordOne(outbox, dealCreated(dealId))).toEqual([]);
		expect(await deliveriesFor(dealId)).toEqual([]);
	});
});

describe("InferOps webhook delivery", () => {
	it("sends a signed POST and logs it delivered", async () => {
		const target = receiver(204);
		try {
			const outbox = outboxFor(target.url);
			const dealId = `webhook-sent-${suffix}`;
			const [id] = await recordOne(outbox, dealCreated(dealId));
			const before = Math.floor(Date.now() / 1000);

			expect(await outbox.deliverDue([id ?? ""])).toEqual({
				attempted: 1,
				delivered: 1,
				retrying: 0,
				failed: 0,
				superseded: 0,
			});

			const [request] = target.received;
			expect(target.received).toHaveLength(1);
			const timestamp = Number(request?.headers.get("x-infercrm-timestamp"));
			expect(timestamp).toBeGreaterThanOrEqual(before);
			expect(request?.headers.get("x-infercrm-delivery")).toBe(id ?? "");
			expect(request?.headers.get("x-infercrm-event")).toBe("deal.created");
			expect(request?.headers.get("content-type")).toBe("application/json");
			expect(request?.headers.get("x-infercrm-signature")).toBe(
				`v1=${createHmac("sha256", SECRET)
					.update(`${timestamp}.${request?.body}`)
					.digest("hex")}`,
			);
			expect(
				parseInferopsWebhookPayload(JSON.parse(request?.body ?? "")),
			).toEqual({
				id: id ?? "",
				type: "deal.created",
				occurredAt: "2026-12-06T12:00:00.000Z",
				data: {
					dealId,
					dealRevision: 1,
					pipelineId: DEFAULT_PIPELINE_ID,
					stageId: DEFAULT_STAGE_IDS.demoBooked,
					outcome: "open",
					previousStageId: null,
				},
			});

			const row = await db.webhookDelivery.findUniqueOrThrow({
				where: { id: id ?? "" },
			});
			expect(row.status).toBe("DELIVERED");
			expect(row.attempts).toBe(1);
			expect(row.lastStatusCode).toBe(204);
			expect(row.deliveredAt).not.toBeNull();
		} finally {
			target.stop();
		}
	});

	it("backs off after a refusal and fails for good at the last attempt", async () => {
		const target = receiver(503);
		try {
			const outbox = outboxFor(target.url);
			const [id] = await recordOne(
				outbox,
				dealCreated(`webhook-refused-${suffix}`),
			);
			const deliveryId = id ?? "";

			expect(await outbox.deliverDue([deliveryId])).toEqual({
				attempted: 1,
				delivered: 0,
				retrying: 1,
				failed: 0,
				superseded: 0,
			});
			const waiting = await db.webhookDelivery.findUniqueOrThrow({
				where: { id: deliveryId },
			});
			expect(waiting.status).toBe("PENDING");
			expect(waiting.attempts).toBe(1);
			expect(waiting.lastStatusCode).toBe(503);
			expect(waiting.lastError).toBe("HTTP 503");
			const wait =
				waiting.nextAttemptAt.getTime() -
				(waiting.lastAttemptAt?.getTime() ?? 0);
			expect(wait).toBeGreaterThan(retryDelayMs(1) - 5_000);
			expect(wait).toBeLessThan(retryDelayMs(1) + 5_000);

			expect((await outbox.deliverDue([deliveryId])).attempted).toBe(0);

			await db.webhookDelivery.update({
				where: { id: deliveryId },
				data: {
					attempts: WEBHOOKS.delivery.maxAttempts - 1,
					nextAttemptAt: new Date(Date.now() - 1_000),
				},
			});
			expect(await outbox.deliverDue([deliveryId])).toEqual({
				attempted: 1,
				delivered: 0,
				retrying: 0,
				failed: 1,
				superseded: 0,
			});
			const failed = await db.webhookDelivery.findUniqueOrThrow({
				where: { id: deliveryId },
			});
			expect(failed.status).toBe("FAILED");
			expect(failed.attempts).toBe(WEBHOOKS.delivery.maxAttempts);
			expect(target.received).toHaveLength(2);
		} finally {
			target.stop();
		}
	});

	it("records a network failure and keeps the delivery for a retry", async () => {
		const target = receiver(200);
		const url = target.url;
		target.stop();
		const outbox = outboxFor(url);
		const [id] = await recordOne(
			outbox,
			dealCreated(`webhook-unreachable-${suffix}`),
		);

		expect((await outbox.deliverDue([id ?? ""])).retrying).toBe(1);
		const row = await db.webhookDelivery.findUniqueOrThrow({
			where: { id: id ?? "" },
		});
		expect(row.status).toBe("PENDING");
		expect(row.lastStatusCode).toBeNull();
		expect(row.lastError).not.toBeNull();
	});
});

describe("InferOps webhook claims", () => {
	it("lets a stale sender record nothing once a later claim has delivered", async () => {
		let releaseStale: (() => void) | undefined;
		const staleHeld = new Promise<void>((resolve) => {
			releaseStale = resolve;
		});
		let staleArrived: (() => void) | undefined;
		const staleReached = new Promise<void>((resolve) => {
			staleArrived = resolve;
		});
		let calls = 0;
		const server = Bun.serve({
			port: 0,
			async fetch(request) {
				await request.text();
				calls += 1;
				if (calls === 1) {
					staleArrived?.();
					await staleHeld;
					return new Response(null, { status: 503 });
				}
				return new Response(null, { status: 204 });
			},
		});
		try {
			const url = `http://127.0.0.1:${server.port}/inferops/crm-webhook`;
			const workerA = outboxFor(url);
			const workerB = outboxFor(url);
			const [id] = await recordOne(
				workerA,
				dealCreated(`webhook-stale-${suffix}`),
			);
			const deliveryId = id ?? "";

			const staleRun = workerA.deliverDue([deliveryId]);
			await staleReached;
			await db.webhookDelivery.update({
				where: { id: deliveryId },
				data: { nextAttemptAt: new Date(Date.now() - 1_000) },
			});
			expect(await workerB.deliverDue([deliveryId])).toEqual({
				attempted: 1,
				delivered: 1,
				retrying: 0,
				failed: 0,
				superseded: 0,
			});
			releaseStale?.();
			expect(await staleRun).toEqual({
				attempted: 1,
				delivered: 0,
				retrying: 0,
				failed: 0,
				superseded: 1,
			});

			const row = await db.webhookDelivery.findUniqueOrThrow({
				where: { id: deliveryId },
			});
			expect(row.status).toBe("DELIVERED");
			expect(row.deliveredAt).not.toBeNull();
			expect(row.lastStatusCode).toBe(204);
			expect(row.lastError).toBeNull();
			expect(row.attempts).toBe(2);
			expect(row.claimToken).toBeNull();
		} finally {
			releaseStale?.();
			server.stop(true);
		}
	});

	it("does not hand a row out again while its claim is live", async () => {
		const target = receiver(204);
		try {
			const outbox = outboxFor(target.url);
			const [id] = await recordOne(
				outbox,
				dealCreated(`webhook-leased-${suffix}`),
			);
			await db.webhookDelivery.update({
				where: { id: id ?? "" },
				data: {
					status: "SENDING",
					claimToken: crypto.randomUUID(),
					nextAttemptAt: new Date(Date.now() + 60_000),
				},
			});
			expect((await outbox.deliverDue([id ?? ""])).attempted).toBe(0);
			expect(target.received).toHaveLength(0);
		} finally {
			target.stop();
		}
	});

	it("leases a claim for the whole batch at the worst-case timeout", () => {
		expect(WEBHOOKS.delivery.leaseMs).toBeGreaterThan(
			WEBHOOKS.delivery.batchSize * WEBHOOKS.delivery.timeoutMs,
		);
	});
});

describe("InferOps webhook from deal writes", () => {
	it("records in the write's transaction and sends after commit, also under InferOps authority", async () => {
		const target = receiver(200);
		try {
			const outbox = outboxFor(target.url);
			const trigger = new AgentTriggerService(db, outbox);
			const deals = new DealsService(
				db,
				trigger,
				new ActivityStampService(db),
				new ConversionService(db),
				new FieldsService(db, trigger),
			);

			const deal = await deals.create({
				name: `Webhook deal ${suffix}`,
				companyId,
				ownerId,
			});
			dealIds.push(deal.id);
			await withInferopsAuthority(() =>
				deals.setStage(
					{ id: deal.id, stageId: DEFAULT_STAGE_IDS.closedWon },
					ownerId,
				),
			);

			const rows = await settled(deal.id, 2);
			expect(rows.map((row) => [row.event, row.status])).toEqual([
				["deal.created", "DELIVERED"],
				["deal.stage_changed", "DELIVERED"],
			]);
			const changed = parseInferopsWebhookPayload(rows[1]?.payload);
			expect(changed.data).toEqual({
				dealId: deal.id,
				dealRevision: 2,
				pipelineId: DEFAULT_PIPELINE_ID,
				stageId: DEFAULT_STAGE_IDS.closedWon,
				outcome: "won",
				previousStageId: DEFAULT_STAGE_IDS.demoBooked,
			});
			expect(
				target.received.map((request) =>
					request.headers.get("x-infercrm-event"),
				),
			).toEqual(["deal.created", "deal.stage_changed"]);
		} finally {
			target.stop();
		}
	});

	it("raises the deal revision on each stage change and signs it into the body", async () => {
		const target = receiver(200);
		try {
			const outbox = outboxFor(target.url);
			const trigger = new AgentTriggerService(db, outbox);
			const deals = new DealsService(
				db,
				trigger,
				new ActivityStampService(db),
				new ConversionService(db),
				new FieldsService(db, trigger),
			);

			const deal = await deals.create({
				name: `Revision deal ${suffix}`,
				companyId,
				ownerId,
			});
			dealIds.push(deal.id);
			await deals.setStage(
				{ id: deal.id, stageId: DEFAULT_STAGE_IDS.contractSent },
				ownerId,
			);
			await deals.setStage(
				{ id: deal.id, stageId: DEFAULT_STAGE_IDS.contractSent },
				ownerId,
			);
			await deals.setStage(
				{ id: deal.id, stageId: DEFAULT_STAGE_IDS.closedWon },
				ownerId,
			);

			expect(
				await db.deal.findUniqueOrThrow({
					where: { id: deal.id },
					select: { revision: true },
				}),
			).toEqual({ revision: 3 });

			await settled(deal.id, 3);
			const signed = target.received.map((request) => {
				const timestamp = request.headers.get("x-infercrm-timestamp");
				expect(request.headers.get("x-infercrm-signature")).toBe(
					`v1=${createHmac("sha256", SECRET)
						.update(`${timestamp}.${request.body}`)
						.digest("hex")}`,
				);
				const payload = parseInferopsWebhookPayload(JSON.parse(request.body));
				if (payload.type === "company.primary_contact_changed")
					throw new Error(
						"A deal change cannot emit a primary contact change.",
					);
				return [payload.type, payload.data.dealRevision];
			});
			expect(signed).toEqual([
				["deal.created", 1],
				["deal.stage_changed", 2],
				["deal.stage_changed", 3],
			]);
		} finally {
			target.stop();
		}
	});

	it("records nothing when the write rolls back", async () => {
		const target = receiver(200);
		try {
			const outbox = outboxFor(target.url);
			const trigger = new AgentTriggerService(db, outbox);
			const dealId = `webhook-rollback-${suffix}`;
			await expect(
				trigger.withCrmEvents(async (_tx, emit) => {
					await emit(dealCreated(dealId));
					throw new Error("write refused");
				}),
			).rejects.toThrow("write refused");
			expect(await deliveriesFor(dealId)).toEqual([]);
			expect(target.received).toHaveLength(0);
		} finally {
			target.stop();
		}
	});
});
