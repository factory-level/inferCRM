import { randomUUID } from "node:crypto";
import { type Db, Prisma, StageOutcome, WebhookDeliveryStatus } from "@crm/db";
import {
	INFEROPS_WEBHOOK_HEADERS,
	type InferopsWebhookEvent,
	type InferopsWebhookPayload,
	inferopsWebhookPayload,
	PRIMARY_CONTACT_EVENT,
	parseInferopsWebhookPayload,
} from "@crm/validation/inferops-webhook";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";
import type { CrmEventInput } from "../agent/agent-trigger.service";
import type { EnvironmentVariables } from "../config/env.validation";
import { InjectDatabase } from "../database/database.constants";
import { signWebhook } from "./webhook-signature";
import { retryDelayMs, WEBHOOKS } from "./webhooks-config";

const stageOutcome = z.enum(
	Object.values(StageOutcome) as [StageOutcome, ...StageOutcome[]],
);

const dealRevision = z.number().int().positive();

const dealCreatedData = z.object({
	revision: dealRevision,
	stageId: z.string().min(1),
	pipelineId: z.string().min(1),
	outcome: stageOutcome,
});

const dealStageChangedData = z.object({
	revision: dealRevision,
	from: z.string().min(1).nullable(),
	to: z.string().min(1),
	pipelineId: z.string().min(1),
	outcome: stageOutcome,
});

const WIRE_OUTCOME = {
	OPEN: "open",
	WON: "won",
	LOST: "lost",
} as const satisfies Record<StageOutcome, string>;

type WebhookTarget = { url: string; secret: string };

type ClaimedDelivery = {
	id: string;
	claimToken: string;
	event: string;
	payload: Prisma.JsonValue;
	attempts: number;
	createdAt: Date;
};

export type DeliveryRunResult = {
	attempted: number;
	delivered: number;
	retrying: number;
	failed: number;
	superseded: number;
};

type DeliveryOutcome = Exclude<keyof DeliveryRunResult, "attempted">;

const EMPTY_RUN: DeliveryRunResult = {
	attempted: 0,
	delivered: 0,
	retrying: 0,
	failed: 0,
	superseded: 0,
};

export function webhookPayloadFor(
	input: CrmEventInput,
	id: string,
): InferopsWebhookPayload | null {
	if (input.type === "deal.created") {
		const data = dealCreatedData.parse(input.data);
		return wirePayload(id, "deal.created", input, {
			revision: data.revision,
			stageId: data.stageId,
			pipelineId: data.pipelineId,
			outcome: data.outcome,
			previousStageId: null,
		});
	}
	if (input.type === "deal.stage.changed") {
		const data = dealStageChangedData.parse(input.data);
		return wirePayload(id, "deal.stage_changed", input, {
			revision: data.revision,
			stageId: data.to,
			pipelineId: data.pipelineId,
			outcome: data.outcome,
			previousStageId: data.from,
		});
	}
	return null;
}

function wirePayload(
	id: string,
	type: InferopsWebhookEvent,
	input: CrmEventInput,
	stage: {
		revision: number;
		stageId: string;
		pipelineId: string;
		outcome: StageOutcome;
		previousStageId: string | null;
	},
): InferopsWebhookPayload {
	return parseInferopsWebhookPayload({
		id,
		type,
		occurredAt: input.occurredAt.toISOString(),
		data: {
			dealId: input.record.id,
			dealRevision: stage.revision,
			pipelineId: stage.pipelineId,
			stageId: stage.stageId,
			outcome: WIRE_OUTCOME[stage.outcome],
			previousStageId: stage.previousStageId,
		},
	});
}

@Injectable()
export class WebhookOutboxService {
	private readonly logger = new Logger(WebhookOutboxService.name);
	private readonly target: WebhookTarget | null;

	constructor(
		@InjectDatabase() private readonly db: Db,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {
		const url = config.get("INFEROPS_WEBHOOK_URL", { infer: true });
		const secret = config.get("INFEROPS_WEBHOOK_SECRET", { infer: true });
		this.target = url && secret ? { url, secret } : null;
		if (Boolean(url) !== Boolean(secret)) {
			this.logger.warn({
				message:
					"INFEROPS_WEBHOOK_URL and INFEROPS_WEBHOOK_SECRET must both be set. The InferOps webhook is off.",
			});
		}
	}

	get enabled(): boolean {
		return this.target !== null;
	}

	async record(
		tx: Prisma.TransactionClient,
		events: readonly CrmEventInput[],
	): Promise<string[]> {
		if (!this.target) return [];
		const rows = events.flatMap((input) => {
			const id = randomUUID();
			const payload = webhookPayloadFor(input, id);
			return payload ? [{ id, event: payload.type, payload }] : [];
		});
		if (rows.length === 0) return [];
		await tx.webhookDelivery.createMany({ data: rows });
		return rows.map((row) => row.id);
	}

	async deliverRecorded(ids: readonly string[]): Promise<void> {
		if (ids.length === 0) return;
		try {
			await this.deliverDue(ids);
		} catch (error) {
			this.logger.error(
				{ message: "Webhook delivery failed to run", deliveries: ids.length },
				error instanceof Error ? error.stack : undefined,
			);
		}
	}

	async deliverDue(ids?: readonly string[]): Promise<DeliveryRunResult> {
		if (!this.target) return EMPTY_RUN;
		const target = this.target;
		const only =
			ids === undefined
				? Prisma.empty
				: Prisma.sql`AND id = ANY(${[...ids]}::text[])`;
		const claimToken = randomUUID();
		const claimed = await this.db.$queryRaw<ClaimedDelivery[]>`
			UPDATE "webhookDelivery"
			SET "attempts" = "attempts" + 1,
				"status" = 'SENDING',
				"claimToken" = ${claimToken},
				"lastAttemptAt" = now(),
				"nextAttemptAt" = now() + make_interval(secs => ${WEBHOOKS.delivery.leaseMs / 1000})
			WHERE id IN (
				SELECT id FROM "webhookDelivery"
				WHERE status IN ('PENDING', 'SENDING') AND "nextAttemptAt" <= now() ${only}
				ORDER BY "createdAt", id
				LIMIT ${WEBHOOKS.delivery.batchSize}
				FOR UPDATE SKIP LOCKED
			)
			RETURNING id, "claimToken", event, payload, attempts, "createdAt"
		`;

		const result = { ...EMPTY_RUN, attempted: claimed.length };
		claimed.sort(
			(a, b) =>
				a.createdAt.getTime() - b.createdAt.getTime() ||
				a.id.localeCompare(b.id),
		);
		for (const delivery of claimed) {
			const outcome = await this.send(target, delivery);
			result[outcome] += 1;
		}
		return result;
	}

	private async isCurrentPrimaryTarget(
		target: WebhookTarget,
		payload: Extract<
			InferopsWebhookPayload,
			{ type: typeof PRIMARY_CONTACT_EVENT }
		>,
	): Promise<boolean> {
		const url = new URL(target.url);
		const { connectionId, instanceId, generation } = payload.data;
		if (
			url.pathname !== `/crm/ingress/${connectionId}` ||
			url.username ||
			url.password ||
			url.search ||
			url.hash ||
			(url.protocol !== "https:" &&
				!(
					url.protocol === "http:" &&
					["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
				))
		)
			return false;
		const binding = await this.db.primaryWebhookBinding.findUnique({
			where: { id: 1 },
		});
		return Boolean(
			binding?.enabled &&
				binding.connectionId === connectionId &&
				binding.instanceId === instanceId &&
				binding.generation === generation &&
				binding.tenantId ===
					this.config.get("INFERLAB_TENANT_ID", { infer: true }) &&
				binding.spaceId ===
					this.config.get("INFEROPS_SPACE_ID", { infer: true }) &&
				binding.environmentId ===
					this.config.get("INFERLAB_ENVIRONMENT_ID", { infer: true }),
		);
	}

	private async send(
		target: WebhookTarget,
		delivery: ClaimedDelivery,
	): Promise<DeliveryOutcome> {
		let statusCode: number | null = null;
		let failure: string | null = null;

		try {
			const parsed = inferopsWebhookPayload.safeParse(delivery.payload);
			if (
				!parsed.success ||
				parsed.data.id !== delivery.id ||
				parsed.data.type !== delivery.event ||
				(parsed.data.type === PRIMARY_CONTACT_EVENT &&
					!(await this.isCurrentPrimaryTarget(target, parsed.data)))
			) {
				const settled = await this.settle(delivery, {
					status: WebhookDeliveryStatus.FAILED,
					claimToken: null,
					lastStatusCode: null,
					lastError: "Invalid delivery or inactive pairing",
				});
				return settled ? "failed" : this.superseded(delivery, null);
			}
			const payload = parsed.data;
			const rawBody = JSON.stringify(payload);
			const timestamp = Math.floor(Date.now() / 1000);
			const response = await fetch(target.url, {
				method: "POST",
				redirect: "manual",
				signal: AbortSignal.timeout(WEBHOOKS.delivery.timeoutMs),
				headers: {
					"content-type": "application/json",
					[INFEROPS_WEBHOOK_HEADERS.delivery]: delivery.id,
					[INFEROPS_WEBHOOK_HEADERS.event]: payload.type,
					[INFEROPS_WEBHOOK_HEADERS.timestamp]: String(timestamp),
					[INFEROPS_WEBHOOK_HEADERS.signature]: signWebhook(
						target.secret,
						timestamp,
						rawBody,
					),
				},
				body: rawBody,
			});
			statusCode = response.status;
			await response.body?.cancel();
			if (response.ok) {
				const settled = await this.settle(delivery, {
					status: WebhookDeliveryStatus.DELIVERED,
					claimToken: null,
					deliveredAt: new Date(),
					lastStatusCode: statusCode,
					lastError: null,
				});
				return settled ? "delivered" : this.superseded(delivery, statusCode);
			}
			failure = `HTTP ${statusCode}`;
		} catch (error) {
			failure = error instanceof Error ? error.name : "Unknown error";
		}

		const exhausted = delivery.attempts >= WEBHOOKS.delivery.maxAttempts;
		const settled = await this.settle(delivery, {
			status: exhausted
				? WebhookDeliveryStatus.FAILED
				: WebhookDeliveryStatus.PENDING,
			claimToken: null,
			nextAttemptAt: new Date(Date.now() + retryDelayMs(delivery.attempts)),
			lastStatusCode: statusCode,
			lastError: failure.slice(0, WEBHOOKS.delivery.lastErrorMaxLength),
		});
		if (!settled) return this.superseded(delivery, statusCode);
		this.logger.warn({
			message: exhausted
				? "Webhook delivery failed for good"
				: "Webhook delivery will retry",
			deliveryId: delivery.id,
			event: delivery.event,
			attempts: delivery.attempts,
			statusCode,
		});
		return exhausted ? "failed" : "retrying";
	}

	private async settle(
		delivery: ClaimedDelivery,
		data: Prisma.WebhookDeliveryUpdateManyMutationInput,
	): Promise<boolean> {
		const { count } = await this.db.webhookDelivery.updateMany({
			where: {
				id: delivery.id,
				claimToken: delivery.claimToken,
				status: WebhookDeliveryStatus.SENDING,
			},
			data,
		});
		return count === 1;
	}

	private superseded(
		delivery: ClaimedDelivery,
		statusCode: number | null,
	): "superseded" {
		this.logger.warn({
			message:
				"Webhook delivery attempt was superseded by a later claim; its result is not recorded",
			deliveryId: delivery.id,
			event: delivery.event,
			attempts: delivery.attempts,
			statusCode,
		});
		return "superseded";
	}
}
