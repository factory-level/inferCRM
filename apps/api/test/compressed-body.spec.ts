import { expect, test } from "bun:test";
import { join } from "node:path";

test("valid and trailing-byte gzip bodies leave JSON and form parsers responsive", async () => {
	for (const runtime of ["node", process.execPath]) {
		const child = Bun.spawn(
			[runtime, join(import.meta.dir, "fixtures/compressed-body.mjs")],
			{ stdout: "pipe", stderr: "pipe" },
		);
		const [code, output, error] = await Promise.all([
			child.exited,
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
		]);
		expect(error).toBe("");
		expect(code).toBe(0);
		expect(output).toContain(
			"compressed requests preserve server availability",
		);
	}
}, 30_000);
