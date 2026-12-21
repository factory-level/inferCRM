import { afterEach, describe, expect, it } from "bun:test";
import { AGENT_SWITCH } from "@crm/env/agent";
import { agentSwitchRefusal } from "../lib/agent-switch";

const saved = process.env[AGENT_SWITCH.variable];

afterEach(() => {
	if (saved === undefined) delete process.env[AGENT_SWITCH.variable];
	else process.env[AGENT_SWITCH.variable] = saved;
});

describe("the agent proxy switch", () => {
	it("refuses with 404 and the switch message while the agent is off", async () => {
		delete process.env[AGENT_SWITCH.variable];

		const refusal = agentSwitchRefusal();
		expect(refusal?.status).toBe(404);
		expect(refusal?.headers.get("cache-control")).toBe("no-store");
		expect(await refusal?.json()).toEqual({ error: AGENT_SWITCH.offMessage });
	});

	it("stays off for any value but the literal 1", () => {
		for (const value of ["true", "yes", "on", "0", ""]) {
			process.env[AGENT_SWITCH.variable] = value;
			expect(agentSwitchRefusal()?.status).toBe(404);
		}
	});

	it("lets the request through while the agent is on", () => {
		process.env[AGENT_SWITCH.variable] = AGENT_SWITCH.on;

		expect(agentSwitchRefusal()).toBeNull();
	});
});
