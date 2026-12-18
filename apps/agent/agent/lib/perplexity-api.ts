import type { ModelCompletion } from "@inferlab/infereval-capture";
import { z } from "zod";
import { billedReceipt, UNPRICED } from "./infereval-price";

const ENDPOINT = "https://api.perplexity.ai/chat/completions";
const TIMEOUT_MS = 45_000;

export type Answer = {
	text: string;
	citations: string[];
};

export type Outcome<T> = { ok: true; data: T } | { ok: false; reason: string };

const tokens = z.number().int().nonnegative();

const metering = z
	.object({
		model: z.string().min(1).optional(),
		usage: z
			.object({
				prompt_tokens: tokens,
				completion_tokens: tokens,
				cost: z.object({ total_cost: z.number().finite() }).optional(),
			})
			.optional(),
	})
	.catch({});

type Metering = z.infer<typeof metering>;

const answerBody = z
	.object({
		choices: z
			.array(
				z.object({
					message: z.object({ content: z.string().optional() }).optional(),
				}),
			)
			.optional(),
		citations: z.array(z.string()).optional(),
		search_results: z
			.array(z.object({ url: z.string().optional() }))
			.optional(),
	})
	.catch({});

export type Reply = { outcome: Outcome<Answer>; metering: Metering };

export type AskOptions = {
	model?: "sonar" | "sonar-pro";
	domains?: string[];
	system?: string;
};

export function perplexityCompletion({
	outcome,
	metering: metered,
}: Reply): ModelCompletion {
	return {
		output: outcome.ok ? outcome.data.text : outcome.reason,
		usage: metered.usage
			? {
					input_tokens: metered.usage.prompt_tokens,
					output_tokens: metered.usage.completion_tokens,
				}
			: undefined,
		answered: { provider: "perplexity", model: metered.model },
		price: metered.usage
			? billedReceipt(metered.usage.cost?.total_cost)
			: UNPRICED,
	};
}

export async function requestAnswer(
	question: string,
	options: AskOptions,
): Promise<Reply> {
	const apiKey = process.env.PERPLEXITY_API_KEY;
	if (!apiKey) {
		return {
			outcome: { ok: false, reason: "No PERPLEXITY_API_KEY." },
			metering: {},
		};
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

	try {
		const response = await fetch(ENDPOINT, {
			method: "POST",
			headers: {
				authorization: `Bearer ${apiKey}`,
				"content-type": "application/json",
			},
			signal: controller.signal,
			body: JSON.stringify({
				model: options.model ?? "sonar",
				messages: [
					...(options.system
						? [{ role: "system", content: options.system }]
						: []),
					{ role: "user", content: question },
				],
				search_domain_filter: options.domains,
			}),
		});

		if (!response.ok) {
			return {
				outcome: { ok: false, reason: `HTTP ${response.status}` },
				metering: {},
			};
		}

		const json = await response.json();
		const metered = metering.parse(json);
		const body = answerBody.parse(json);

		const text = body.choices?.[0]?.message?.content?.trim() ?? "";
		if (!text) {
			return {
				outcome: { ok: false, reason: "Empty answer." },
				metering: metered,
			};
		}

		const citations =
			body.citations ??
			(body.search_results ?? []).flatMap((r) => (r.url ? [r.url] : []));

		return {
			outcome: { ok: true, data: { text, citations } },
			metering: metered,
		};
	} catch (error) {
		const aborted = error instanceof Error && error.name === "AbortError";
		return {
			outcome: {
				ok: false,
				reason: aborted
					? `Timed out after ${TIMEOUT_MS}ms.`
					: error instanceof Error
						? error.message
						: String(error),
			},
			metering: {},
		};
	} finally {
		clearTimeout(timer);
	}
}
