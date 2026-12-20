import type { LanguageModel } from "ai";
import { z } from "zod";

type LocalModel = Extract<LanguageModel, { specificationVersion: "v3" }>;

export const SUBSCRIPTION_PROVIDER = "inferlab.local-subscription";

const tokenCount = z.number().int().nonnegative();
type Options = Parameters<LocalModel["doGenerate"]>[0];

const replySchema = z.object({
	model: z.string().min(1).optional(),
	usage: z
		.object({
			prompt_tokens: tokenCount,
			completion_tokens: tokenCount,
			prompt_tokens_details: z
				.object({ cached_tokens: tokenCount.optional() })
				.optional(),
		})
		.optional(),
	choices: z.tuple([
		z.object({
			message: z.object({
				content: z.string().nullable(),
				tool_calls: z
					.array(
						z.object({
							id: z.string(),
							function: z.object({ name: z.string(), arguments: z.string() }),
						}),
					)
					.optional(),
			}),
		}),
	]),
});

function encodePrompt(prompt: Options["prompt"]) {
	return prompt.flatMap((message) => {
		if (message.role === "system")
			return [{ role: "system", content: message.content }];
		const text: string[] = [];
		const toolCalls = [];
		const results = [];
		for (const part of message.content) {
			switch (part.type) {
				case "text":
					text.push(part.text);
					break;
				case "reasoning":
					break;
				case "tool-call":
					toolCalls.push({
						id: part.toolCallId,
						type: "function",
						function: {
							name: part.toolName,
							arguments: JSON.stringify(part.input),
						},
					});
					break;
				case "tool-result":
					results.push({
						role: "tool",
						tool_call_id: part.toolCallId,
						content: JSON.stringify(part.output),
					});
					break;
				default:
					throw new Error(
						"This input is not supported by the local subscription model.",
					);
			}
		}
		if (message.role === "tool") return results;
		return [
			{
				role: message.role,
				content: text.join("\n"),
				tool_calls: toolCalls.length ? toolCalls : undefined,
			},
			...results,
		];
	});
}

export interface LocalModelSelection {
	model: LocalModel;
	modelContextWindowTokens: number;
}

export function subscriptionSelection(modelId?: string): LocalModelSelection {
	const url = process.env.INFERLAB_SUBSCRIPTION_URL;
	const token = process.env.INFERLAB_SUBSCRIPTION_TOKEN;
	if (!url && !token)
		throw new Error("Local subscription gateway is not configured.");
	if (
		process.env.NODE_ENV !== "development" ||
		!url ||
		!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(url) ||
		!token ||
		!/^[a-zA-Z0-9_-]{32,}$/.test(token)
	) {
		throw new Error("Invalid local subscription gateway configuration.");
	}
	const id = modelId && /^(codex|openai\/)/.test(modelId) ? "codex" : "claude";
	const generate: LocalModel["doGenerate"] = async (options) => {
		const tools = options.tools?.map((tool) => {
			if (tool.type !== "function")
				throw new Error("Provider tools are unavailable in local dev.");
			return {
				type: "function",
				function: {
					name: tool.name,
					description: tool.description,
					parameters: tool.inputSchema,
				},
			};
		});
		const format = options.responseFormat;
		const response = await fetch(`${url}/chat/completions`, {
			method: "POST",
			redirect: "error",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
			},
			signal: options.abortSignal,
			body: JSON.stringify({
				model: id,
				messages: encodePrompt(options.prompt),
				tools,
				tool_choice:
					options.toolChoice?.type === "tool"
						? {
								type: "function",
								function: { name: options.toolChoice.toolName },
							}
						: options.toolChoice?.type,
				response_format:
					format?.type === "json"
						? format.schema
							? {
									type: "json_schema",
									json_schema: {
										name: format.name ?? "result",
										schema: format.schema,
									},
								}
							: { type: "json_object" }
						: undefined,
			}),
		});
		if (!response.ok)
			throw new Error(
				`Local subscription gateway answered ${response.status}.`,
			);
		const reply = replySchema.parse(await response.json());
		const { message } = reply.choices[0];
		const cached = reply.usage?.prompt_tokens_details?.cached_tokens;
		const content: Awaited<ReturnType<LocalModel["doGenerate"]>>["content"] =
			[];
		if (message.content) content.push({ type: "text", text: message.content });
		for (const call of message.tool_calls ?? []) {
			content.push({
				type: "tool-call",
				toolCallId: call.id,
				toolName: call.function.name,
				input: call.function.arguments,
			});
		}
		return {
			content,
			finishReason: {
				unified: message.tool_calls?.length ? "tool-calls" : "stop",
				raw: undefined,
			},
			usage: {
				inputTokens: {
					total: reply.usage?.prompt_tokens,
					noCache:
						reply.usage && cached !== undefined
							? reply.usage.prompt_tokens - cached
							: undefined,
					cacheRead: cached,
					cacheWrite: undefined,
				},
				outputTokens: {
					total: reply.usage?.completion_tokens,
					text: undefined,
					reasoning: undefined,
				},
			},
			response: { modelId: reply.model },
			warnings: [],
		};
	};
	const model: LocalModel = {
		specificationVersion: "v3",
		provider: SUBSCRIPTION_PROVIDER,
		modelId: id,
		supportedUrls: {},
		doGenerate: generate,
		async doStream(options) {
			const result = await generate(options);
			return {
				stream: new ReadableStream({
					start(controller) {
						controller.enqueue({ type: "stream-start", warnings: [] });
						controller.enqueue({
							type: "response-metadata",
							modelId: result.response?.modelId,
						});
						for (const entry of result.content) {
							if (entry.type === "text") {
								controller.enqueue({ type: "text-start", id: "text" });
								controller.enqueue({
									type: "text-delta",
									id: "text",
									delta: entry.text,
								});
								controller.enqueue({ type: "text-end", id: "text" });
							} else if (entry.type === "tool-call") controller.enqueue(entry);
						}
						controller.enqueue({
							type: "finish",
							usage: result.usage,
							finishReason: result.finishReason,
						});
						controller.close();
					},
				}),
			};
		},
	};
	return { model, modelContextWindowTokens: 64_000 };
}

export function hasSubscriptionModel() {
	return Boolean(
		process.env.INFERLAB_SUBSCRIPTION_URL ||
			process.env.INFERLAB_SUBSCRIPTION_TOKEN,
	);
}
