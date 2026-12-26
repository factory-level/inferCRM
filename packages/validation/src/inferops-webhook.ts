import { z } from "zod";
import { parse } from "./index";

const DEAL_WEBHOOK_EVENTS = ["deal.created", "deal.stage_changed"] as const;

export const PRIMARY_CONTACT_EVENT = "company.primary_contact_changed";
export const INFEROPS_WEBHOOK_EVENTS = [
	...DEAL_WEBHOOK_EVENTS,
	PRIMARY_CONTACT_EVENT,
] as const;

export type InferopsWebhookEvent = (typeof INFEROPS_WEBHOOK_EVENTS)[number];

export const INFEROPS_WEBHOOK_HEADERS = {
	delivery: "x-infercrm-delivery",
	event: "x-infercrm-event",
	timestamp: "x-infercrm-timestamp",
	signature: "x-infercrm-signature",
} as const;

export const inferopsWebhookOutcome = z.enum(["open", "won", "lost"]);

const dealPayload = z.object({
	id: z.uuid(),
	type: z.enum(DEAL_WEBHOOK_EVENTS),
	occurredAt: z.iso.datetime(),
	data: z.object({
		dealId: z.string().min(1),
		dealRevision: z.number().int().positive(),
		pipelineId: z.string().min(1),
		stageId: z.string().min(1),
		outcome: inferopsWebhookOutcome,
		previousStageId: z.string().min(1).nullable(),
	}),
});

export const primaryContactPayload = z.strictObject({
	id: z.uuid(),
	type: z.literal(PRIMARY_CONTACT_EVENT),
	occurredAt: z.iso.datetime(),
	data: z.strictObject({
		version: z.literal(1),
		companyId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
		relationshipRevision: z.int().positive(),
		revision: z.iso.datetime(),
		connectionId: z.uuid(),
		generation: z.int().positive(),
		instanceId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
	}),
});

export const inferopsWebhookPayload = z.discriminatedUnion("type", [
	dealPayload,
	primaryContactPayload,
]);

export type InferopsWebhookPayload = z.infer<typeof inferopsWebhookPayload>;

export function parseInferopsWebhookPayload(
	value: unknown,
): InferopsWebhookPayload {
	return parse(inferopsWebhookPayload, value, "InferOps webhook payload");
}
