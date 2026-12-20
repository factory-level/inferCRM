import type { ModelCompletion } from "@inferlab/infereval-capture";
import type { JSONValue, ProviderMetadata } from "ai";
import { z } from "zod";
import { SUBSCRIPTION_PROVIDER } from "./subscription-model";

export type PriceReceipt = NonNullable<ModelCompletion["price"]>;
export type AnsweredModel = NonNullable<ModelCompletion["answered"]>;

export const UNPRICED: PriceReceipt = {
	amount_usd: null,
	source: "unavailable",
};

export const SUBSCRIPTION_PLAN: PriceReceipt = {
	amount_usd: null,
	source: "unavailable",
	billing: "plan_estimate",
};

const usd = z.union([z.number(), z.string().trim().min(1).transform(Number)]);

const gatewayMetadata = z.object({
	gateway: z.object({
		cost: usd.optional(),
		routing: z
			.object({
				finalProvider: z.string().min(1).optional(),
				resolvedProvider: z.string().min(1).optional(),
				resolvedProviderApiModelId: z.string().min(1).optional(),
			})
			.optional(),
	}),
});

const rawCacheSplit = z.object({
	cache_creation: z.object({
		ephemeral_1h_input_tokens: z.number().int().nonnegative(),
	}),
});

export function billedReceipt(amount: number | undefined): PriceReceipt {
	return amount !== undefined && Number.isFinite(amount) && amount >= 0
		? { amount_usd: amount, source: "provider", billing: "billed" }
		: UNPRICED;
}

export function stepReceipt(
	provider: string,
	metadata: ProviderMetadata | undefined,
): PriceReceipt {
	if (provider === SUBSCRIPTION_PROVIDER) return SUBSCRIPTION_PLAN;
	const parsed = gatewayMetadata.safeParse(metadata);
	return billedReceipt(parsed.success ? parsed.data.gateway.cost : undefined);
}

export function stepAnswered(
	requested: { provider: string; modelId: string },
	responseModelId: string | undefined,
	metadata: ProviderMetadata | undefined,
): AnsweredModel {
	const parsed = gatewayMetadata.safeParse(metadata);
	const routing = parsed.success ? parsed.data.gateway.routing : undefined;
	return {
		provider:
			routing?.finalProvider ?? routing?.resolvedProvider ?? requested.provider,
		model:
			routing?.resolvedProviderApiModelId ??
			responseModelId ??
			requested.modelId,
	};
}

export function cacheWriteHourTokens(raw: JSONValue | undefined) {
	const parsed = rawCacheSplit.safeParse(raw);
	return parsed.success
		? parsed.data.cache_creation.ephemeral_1h_input_tokens
		: undefined;
}
