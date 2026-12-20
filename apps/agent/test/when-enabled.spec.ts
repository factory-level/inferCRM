import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { AGENT_SWITCH } from "@crm/env/agent";

const script = join(import.meta.dir, "../scripts/when-enabled.ts");

function run(value: string | undefined, command: string[]) {
	const env = { ...process.env };
	if (value === undefined) delete env[AGENT_SWITCH.variable];
	else env[AGENT_SWITCH.variable] = value;
	return spawnSync(process.execPath, [script, ...command], {
		env,
		encoding: "utf8",
	});
}

describe("the agent start switch", () => {
	it("exits cleanly without starting anything while the agent is off", () => {
		for (const value of [undefined, "", "0", "true"]) {
			const result = run(value, ["false"]);
			expect(result.status).toBe(0);
			expect(result.stdout).toContain(AGENT_SWITCH.offMessage);
		}
	});

	it("runs the command and passes its exit code on while the agent is on", () => {
		expect(run(AGENT_SWITCH.on, ["true"]).status).toBe(0);
		expect(run(AGENT_SWITCH.on, ["false"]).status).toBe(1);
	});
});
