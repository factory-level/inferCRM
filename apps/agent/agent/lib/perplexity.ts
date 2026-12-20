import { currentFocus } from "./focus";
import { observeNestedModel } from "./infereval";
import {
	type Answer,
	type AskOptions,
	type Outcome,
	perplexityCompletion,
	requestAnswer,
} from "./perplexity-api";

export function perplexityEnabled(): boolean {
	return Boolean(process.env.PERPLEXITY_API_KEY);
}

export async function ask(
	question: string,
	options: AskOptions = {},
): Promise<Outcome<Answer>> {
	const model = options.model ?? "sonar";
	const reply = await observeNestedModel(
		currentFocus().sessionId ?? undefined,
		"chat",
		{
			provider: "perplexity",
			model,
			system: options.system,
			question,
			domains: options.domains,
		},
		{
			requested: { provider: "perplexity", model },
			invoke: () => requestAnswer(question, options),
			completion: perplexityCompletion,
		},
	);
	return reply.outcome;
}

export async function findProfileUrls(
	terms: string[],
	companyName: string,
): Promise<string[]> {
	const slugs: string[] = [];

	for (const term of terms) {
		const answer = await ask(
			`Find the LinkedIn profile of the person called "${term}" who works at ${companyName}. Reply with their profile URL only.`,
			{ domains: ["linkedin.com"] },
		);

		if (!answer.ok) continue;

		const haystack = [answer.data.text, ...answer.data.citations].join(" ");
		for (const match of haystack.matchAll(
			/linkedin\.com\/in\/([A-Za-z0-9\-_%]+)/g,
		)) {
			const slug = match[1];
			if (slug && !slugs.includes(slug)) slugs.push(slug);
		}

		if (slugs.length > 0) break;
	}

	return slugs;
}
