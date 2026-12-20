import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { SESSION_COOKIE_NAME } from "@crm/auth/cookies";
import { AGENT_SWITCH } from "@crm/env/agent";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const originalResearch = process.env.CRM_RESEARCH_ONBOARDING;
const originalAgentSwitch = process.env[AGENT_SWITCH.variable];
const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
	if (originalAgentSwitch === undefined) {
		delete process.env[AGENT_SWITCH.variable];
	} else {
		process.env[AGENT_SWITCH.variable] = originalAgentSwitch;
	}
	if (originalResearch === undefined) {
		delete process.env.CRM_RESEARCH_ONBOARDING;
	} else {
		process.env.CRM_RESEARCH_ONBOARDING = originalResearch;
	}
});

function request(path: string) {
	return new NextRequest(`http://localhost:32701${path}`, {
		headers: { cookie: `${SESSION_COOKIE_NAME}=synthetic-session` },
	});
}

function source(configured: boolean, onboarded = true, canRename = true) {
	const fetch = async (input: Parameters<typeof globalThis.fetch>[0]) => {
		const url = String(input);
		const data = url.endsWith("/workspace.get")
			? { slug: "suite-electrical", onboarded, canRename }
			: { configured };
		return Response.json({ result: { data } });
	};
	return spyOn(globalThis, "fetch").mockImplementation(
		Object.assign(fetch, { preconnect: originalFetch.preconnect }),
	);
}

describe("canonical CRM destination after setup", () => {
	it("opens the saved instance when research onboarding is disabled", async () => {
		process.env.CRM_RESEARCH_ONBOARDING = "0";
		const fetch = source(false);
		const response = await proxy(request("/suite-electrical"));
		expect(response.headers.get("location")).toBeNull();
		expect(response.headers.get("x-middleware-next")).toBe("1");
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("opens the saved instance while the CRM agent is off", async () => {
		delete process.env.CRM_RESEARCH_ONBOARDING;
		delete process.env[AGENT_SWITCH.variable];
		const fetch = source(false);
		const response = await proxy(request("/suite-electrical"));
		expect(response.headers.get("location")).toBeNull();
		expect(response.headers.get("x-middleware-next")).toBe("1");
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("still requires research setup when enabled and unconfigured", async () => {
		delete process.env.CRM_RESEARCH_ONBOARDING;
		process.env[AGENT_SWITCH.variable] = AGENT_SWITCH.on;
		source(false);
		const response = await proxy(request("/suite-electrical"));
		expect(response.headers.get("location")).toBe(
			"http://localhost:32701/onboarding/research",
		);
	});

	it("allows configured research without another setup redirect", async () => {
		delete process.env.CRM_RESEARCH_ONBOARDING;
		source(true);
		const response = await proxy(request("/suite-electrical"));
		expect(response.headers.get("x-middleware-next")).toBe("1");
	});

	it("does not require a restricted member to rename the instance", async () => {
		process.env.CRM_RESEARCH_ONBOARDING = "0";
		source(false, false, false);
		const response = await proxy(request("/suite-electrical"));
		expect(response.headers.get("x-middleware-next")).toBe("1");
	});
});
