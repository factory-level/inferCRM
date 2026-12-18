import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
	chmod,
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	assertConformance,
	CANONICAL_WORKLOAD,
	canonicalModelScript,
} from "@inferlab/infereval-capture/conformance";
import { OperationalEventSchema } from "@inferlab/infereval-capture/shared";
import { SUBSCRIPTION_PROVIDER } from "../agent/lib/subscription-model";

const SECOND_MS = 1_000;
const CONFORMANCE = {
	enabledVariable: "CRM_INFEREVAL_CONFORMANCE",
	companyId: "company-infereval-conformance",
	spaceId: "space-infereval-conformance",
	serverStartMs: 120 * SECOND_MS,
	turnMs: 120 * SECOND_MS,
	pollMs: 250,
} as const;

const enabled = Boolean(
	process.env[CONFORMANCE.enabledVariable] && process.env.DATABASE_URL,
);

const agentRoot = resolve(import.meta.dir, "..");

const TOOL_SOURCE = `import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
	description: ${JSON.stringify(CANONICAL_WORKLOAD.tool.description)},
	inputSchema: z.object({ id: z.string() }),
	async execute({ id }) {
		if (id !== ${JSON.stringify(CANONICAL_WORKLOAD.tool.input.id)}) {
			throw new Error("The conformance tool answers only the canonical id.");
		}
		return ${JSON.stringify(CANONICAL_WORKLOAD.tool.result)};
	},
});
`;

type ModelRequest = { tools?: { function: { name: string } }[] };

function freePort(): number {
	const probe = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(null, { status: 204 }),
	});
	const port = probe.port;
	probe.stop(true);
	if (!port) throw new Error("No free port.");
	return port;
}

async function until<T>(
	what: string,
	limitMs: number,
	probe: () => Promise<T | null>,
): Promise<T> {
	const deadline = Date.now() + limitMs;
	while (Date.now() < deadline) {
		const value = await probe().catch(() => null);
		if (value !== null) return value;
		await Bun.sleep(CONFORMANCE.pollMs);
	}
	throw new Error(`Timed out waiting for ${what}.`);
}

async function spooled(directory: string): Promise<unknown[]> {
	const names = (await readdir(directory)).filter((name) =>
		name.endsWith(".event.json"),
	);
	return Promise.all(
		names.map(async (name) =>
			JSON.parse(await readFile(join(directory, name), "utf8")),
		),
	);
}

describe.skipIf(!enabled)("InferEval conformance through the Eve agent", () => {
	let workdir = "";
	let spool = "";
	let agentUrl = "";
	let server: ChildProcess | null = null;
	let model: ReturnType<typeof Bun.serve> | null = null;
	const requests: ModelRequest[] = [];
	const log: string[] = [];

	beforeAll(
		async () => {
			workdir = await mkdtemp(join(tmpdir(), "crm-infereval-eve-"));
			spool = join(workdir, "evidence");
			await mkdir(spool, { mode: 0o700 });
			await chmod(spool, 0o700);
			await cp(join(agentRoot, "agent"), join(workdir, "agent"), {
				recursive: true,
			});
			await writeFile(
				join(workdir, "agent/tools", `${CANONICAL_WORKLOAD.tool.name}.ts`),
				TOOL_SOURCE,
			);
			for (const file of ["package.json", "tsconfig.json"]) {
				await cp(join(agentRoot, file), join(workdir, file));
			}
			await symlink(
				join(agentRoot, "node_modules"),
				join(workdir, "node_modules"),
			);

			const script = canonicalModelScript();
			model = Bun.serve({
				hostname: "127.0.0.1",
				port: 0,
				async fetch(request) {
					if (!new URL(request.url).pathname.endsWith("/chat/completions")) {
						return new Response("Not found", { status: 404 });
					}
					requests.push((await request.json()) as ModelRequest);
					const turn = script.next();
					const message =
						turn.type === "tool-call"
							? {
									content: null,
									tool_calls: [
										{
											id: turn.toolCallId,
											type: "function",
											function: {
												name: turn.toolName,
												arguments: JSON.stringify(turn.input),
											},
										},
									],
								}
							: { content: turn.text };
					const { usage, answered } = CANONICAL_WORKLOAD.completion;
					return Response.json({
						model: answered.model,
						usage: {
							prompt_tokens: usage.input_tokens + usage.cache_read_input_tokens,
							completion_tokens: usage.output_tokens,
							prompt_tokens_details: {
								cached_tokens: usage.cache_read_input_tokens,
							},
						},
						choices: [{ message }],
					});
				},
			});

			const config = join(workdir, "infereval.json");
			await writeFile(
				config,
				JSON.stringify({
					enabled: true,
					revision: CANONICAL_WORKLOAD.id,
					mode: "filtered",
					directory: spool,
				}),
			);

			const port = freePort();
			agentUrl = `http://127.0.0.1:${port}`;
			server = spawn(
				join(agentRoot, "node_modules/.bin/eve"),
				[
					"dev",
					"--no-ui",
					"--no-default-extensions",
					"--host",
					"127.0.0.1",
					"--port",
					String(port),
				],
				{
					cwd: workdir,
					detached: true,
					env: {
						...process.env,
						NODE_ENV: "development",
						CRM_TELEMETRY_DISABLED: "1",
						CRM_INFEREVAL_CONFIG: config,
						INFERLAB_TENANT_ID: CONFORMANCE.companyId,
						INFEROPS_SPACE_ID: CONFORMANCE.spaceId,
						INFERLAB_SUBSCRIPTION_URL: `http://127.0.0.1:${model.port}/v1`,
						INFERLAB_SUBSCRIPTION_TOKEN: randomBytes(24).toString("hex"),
						AI_GATEWAY_API_KEY: "",
						PERPLEXITY_API_KEY: "",
					},
					stdio: ["ignore", "pipe", "pipe"],
				},
			);
			for (const stream of [server.stdout, server.stderr]) {
				stream?.on("data", (chunk) => log.push(String(chunk)));
			}
			await until("the Eve server", CONFORMANCE.serverStartMs, async () => {
				const response = await fetch(`${agentUrl}/eve/v1/health`);
				return response.ok ? true : null;
			}).catch((error) => {
				throw new Error(`${error.message}\n${log.join("").slice(-4000)}`);
			});
		},
		CONFORMANCE.serverStartMs + 60 * SECOND_MS,
	);

	afterAll(async () => {
		model?.stop(true);
		if (server?.pid) {
			try {
				process.kill(-server.pid, "SIGTERM");
			} catch {}
		}
		if (workdir) await rm(workdir, { recursive: true, force: true });
	});

	it(
		"emits the canonical agent sequence for the canonical workload",
		async () => {
			const started = await fetch(`${agentUrl}/eve/v1/session`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ message: CANONICAL_WORKLOAD.prompt }),
			});
			expect(started.status).toBe(202);

			const events = await until(
				"the sealed capture",
				CONFORMANCE.turnMs,
				async () => {
					const written = await spooled(spool);
					return written.some(
						(event) => (event as { kind?: string }).kind === "capture.seal",
					)
						? written
						: null;
				},
			).catch((error) => {
				throw new Error(`${error.message}\n${log.join("").slice(-4000)}`);
			});

			expect(requests.length).toBeGreaterThanOrEqual(2);
			expect(requests[0]?.tools?.map((tool) => tool.function.name)).toContain(
				CANONICAL_WORKLOAD.tool.name,
			);

			const result = assertConformance(events, { profile: "agent" });
			expect(result.app).toBe("infercrm");
			expect(result.runtime).toBe("eve");
			expect(result.entrypoint).toBe("crm.chat");
			expect(result.cost).toEqual({
				usage: "reported",
				price_source: "unavailable",
			});
			const responses = events
				.map((event) => OperationalEventSchema.parse(event))
				.filter((event) => event.kind === "model.response");
			expect(responses.length).toBeGreaterThan(1);
			for (const response of responses) {
				expect(response.payload).toMatchObject({
					answered_provider: SUBSCRIPTION_PROVIDER,
					answered_model: CANONICAL_WORKLOAD.completion.answered.model,
					price: {
						amount_usd: null,
						source: "unavailable",
						billing: "plan_estimate",
					},
					usage_observation: {
						status: "reported",
						input_units: 16,
						output_units: 8,
						cache_read_units: 4,
					},
				});
			}
		},
		CONFORMANCE.turnMs + 30 * SECOND_MS,
	);
});
