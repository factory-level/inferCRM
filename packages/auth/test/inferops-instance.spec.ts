import { expect, test } from "bun:test";
import { join } from "node:path";

test("a CRM serves only its own Space, even to a person holding another", async () => {
	const child = Bun.spawn(
		[process.execPath, join(import.meta.dir, "fixtures/inferops-instance.mjs")],
		{
			env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	const [code, output, error] = await Promise.all([
		child.exited,
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
	]);
	expect(error).toBe("");
	expect(code).toBe(0);
	expect(output.trim().split("\n")).toHaveLength(2);
}, 30_000);
