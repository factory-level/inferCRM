import { expect, test } from "bun:test";
import { join } from "node:path";

test("an InferOps delegation is introspected, signed, and mapped to its person", async () => {
	const child = Bun.spawn(
		[
			process.execPath,
			join(import.meta.dir, "fixtures/inferops-delegation.mjs"),
		],
		{
			env: {
				PATH: process.env.PATH ?? "",
				HOME: process.env.HOME ?? "",
				TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
			},
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	const [code, output, error] = await Promise.all([
		child.exited,
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
	]);
	expect(code, error).toBe(0);
	expect(
		output.split("\n").filter((line) => line.startsWith("case: ")),
	).toHaveLength(5);
}, 30_000);
