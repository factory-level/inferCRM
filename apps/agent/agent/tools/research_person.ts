import { defineTool } from "eve/tools";
import { z } from "zod";
import { enabled, unavailable } from "../lib/capabilities";
import { focusOn, spend } from "../lib/focus";
import { localResearch } from "../lib/local-research";
import { ask } from "../lib/perplexity";
import { hasSubscriptionModel } from "../lib/subscription-model";

export default defineTool({
	description:
		"Research a person or company on the open web for sales context — recent news, funding, launches, public statements. Returns cited claims. NOT a source of truth for someone's identity or job title; use get_linkedin_profile for that.",
	inputSchema: z.object({
		question: z
			.string()
			.describe(
				"A specific question, e.g. 'What has Acme announced in the last 6 months?'",
			),
		deep: z
			.boolean()
			.default(false)
			.describe("Reason over more sources. Slower, better for prep briefs."),
	}),
	async execute({ question, deep }, ctx) {
		focusOn({ sessionId: ctx.session.id });
		const local = hasSubscriptionModel();
		if (!local && !(await enabled("PERPLEXITY_API_KEY")))
			return unavailable("PERPLEXITY_API_KEY");

		const charge = spend(deep ? 2 : 1);
		if (!charge.ok) return { ok: false as const, reason: charge.reason };

		if (local) {
			try {
				const result = await localResearch(question, deep);
				return {
					ok: true as const,
					answer: result.text,
					citations: result.citations,
					note: "Limited to public encyclopedia sources in local dev.",
				};
			} catch {
				return {
					ok: false as const,
					reason:
						"The local cited-research route could not retrieve or summarize public sources.",
				};
			}
		}

		const answer = await ask(question, {
			model: deep ? "sonar-pro" : "sonar",
			system:
				"You are researching for a B2B sales rep. Be specific and factual. " +
				"State only what your sources support, prefer recent information, and " +
				"say plainly when you do not know. Never speculate about a person.",
		});

		if (!answer.ok) return { ok: false as const, reason: answer.reason };

		return {
			ok: true as const,
			answer: answer.data.text,
			citations: answer.data.citations,
			note: "Only write claims that have a citation.",
		};
	},
});
