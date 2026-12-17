import { expect, test } from "bun:test";
import { subscriptionSelection } from "../agent/lib/subscription-model";

test("routes a tool intent through the local subscription without a provider credential", async () => {
	const localToken = "synthetic-launch-token-for-the-local-gateway";
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			expect(request.headers.get("authorization")).toBe(`Bearer ${localToken}`);
			expect(new URL(request.url).pathname).toBe("/v1/chat/completions");
			expect(await request.json()).toMatchObject({
				model: "codex",
				messages: [{ role: "user", content: "Find one result" }],
			});
			return Response.json({
				choices: [
					{
						message: {
							content: null,
							tool_calls: [
								{
									id: "call-local",
									function: { name: "lookup", arguments: '{"id":"fixture"}' },
								},
							],
						},
					},
				],
			});
		},
	});
	const previous = {
		NODE_ENV: process.env.NODE_ENV,
		INFERLAB_SUBSCRIPTION_URL: process.env.INFERLAB_SUBSCRIPTION_URL,
		INFERLAB_SUBSCRIPTION_TOKEN: process.env.INFERLAB_SUBSCRIPTION_TOKEN,
	};
	try {
		Object.assign(process.env, {
			NODE_ENV: "development",
			INFERLAB_SUBSCRIPTION_URL: new URL("/v1", server.url).toString(),
			INFERLAB_SUBSCRIPTION_TOKEN: localToken,
		});
		const { model } = subscriptionSelection("openai/fixture");
		const answer = await model.doGenerate({
			prompt: [
				{ role: "user", content: [{ type: "text", text: "Find one result" }] },
			],
			tools: [
				{ type: "function", name: "lookup", inputSchema: { type: "object" } },
			],
		});
		expect(answer.finishReason.unified).toBe("tool-calls");
		expect(answer.content).toEqual([
			{
				type: "tool-call",
				toolCallId: "call-local",
				toolName: "lookup",
				input: '{"id":"fixture"}',
			},
		]);
	} finally {
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		server.stop(true);
	}
});
