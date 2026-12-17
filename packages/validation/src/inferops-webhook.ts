import { z } from "zod";
import { parse } from "./index";

export const INFEROPS_WEBHOOK_EVENTS = [
	"deal.created",
	"deal.stage_changed",
] as const;

export type InferopsWebhookEvent = (typeof INFEROPS_WEBHOOK_EVENTS)[number];

export const INFEROPS_WEBHOOK_HEADERS = {
	delivery: "x-infercrm-delivery",
	event: "x-infercrm-event",
	timestamp: "x-infercrm-timestamp",
	signature: "x-infercrm-signature",
} as const;

export const inferopsWebhookOutcome = z.enum(["open", "won", "lost"]);

export const inferopsWebhookPayload = z.object({
	id: z.uuid(),
	type: z.enum(INFEROPS_WEBHOOK_EVENTS),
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

export type InferopsWebhookPayload = z.infer<typeof inferopsWebhookPayload>;

export function parseInferopsWebhookPayload(
	value: unknown,
): InferopsWebhookPayload {
	return parse(inferopsWebhookPayload, value, "InferOps webhook payload");
}
