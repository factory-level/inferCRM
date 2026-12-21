import { describe, expect, it } from "bun:test";
import { AGENT_SWITCH, agentEnabled } from "../src/agent";

describe("the CRM agent switch", () => {
	it("is off when the variable is unset", () => {
		expect(agentEnabled({})).toBe(false);
	});

	it("is on only for exactly 1", () => {
		expect(agentEnabled({ [AGENT_SWITCH.variable]: "1" })).toBe(true);
		expect(agentEnabled({ [AGENT_SWITCH.variable]: " 1 " })).toBe(true);
		for (const value of ["", "0", "true", "yes", "on", "2"]) {
			expect(agentEnabled({ [AGENT_SWITCH.variable]: value })).toBe(false);
		}
	});
});
