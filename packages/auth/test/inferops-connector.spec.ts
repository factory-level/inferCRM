import { expect, test } from "bun:test";
import { join } from "node:path";

for (const mode of ["central", "native"]) {
	test(`${mode} connector identity and internal-refresh boundaries`, async () => {
		const child = Bun.spawn(
			[
				process.execPath,
				join(import.meta.dir, "fixtures/inferops-connector.mjs"),
				mode,
			],
			{ stdout: "pipe", stderr: "pipe" },
		);
		const [code, output, error] = await Promise.all([
			child.exited,
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
		]);
		expect(error).toBe("");
		expect(code).toBe(0);
		expect(output).toContain("connector boundaries verified");
	});
}
