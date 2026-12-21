import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { AGENT_SWITCH } from "@crm/env/agent";
import { ForbiddenException } from "@nestjs/common";
import { TRPCError } from "@trpc/server";
import type { MiddlewareOptions } from "nestjs-trpc";
import { assertAgentEnabled } from "../src/agent/agent-switch";
import { AgentTriggerService } from "../src/agent/agent-trigger.service";
import { bridge } from "../src/agent/bridge";
import { AgentEnabledMiddleware } from "../src/trpc/middlewares/agent-enabled.middleware";

const suffix = process.env.TEST_RUN_ID ?? "agent-switch-spec";
const name = `Switched Off Co ${suffix}`;
const email = `switched-off-${suffix}@agent-switch.test`.toLowerCase();

const agent = new AgentTriggerService(db);
const saved = {
	switch: process.env[AGENT_SWITCH.variable],
	secret: process.env.AGENT_BRIDGE_SECRET,
};

let companyId: string;
let contactId: string;

function restore(key: string, value: string | undefined) {
	if (value === undefined) delete process.env[key];
	else process.env[key] = value;
}

function turnOff() {
	delete process.env[AGENT_SWITCH.variable];
}

async function clean() {
	if (companyId) await db.agentTask.deleteMany({ where: { companyId } });
	if (contactId) await db.agentTask.deleteMany({ where: { contactId } });
	await db.contact.deleteMany({ where: { email } });
	await db.company.deleteMany({ where: { name } });
}

beforeAll(async () => {
	await clean();
	process.env.AGENT_BRIDGE_SECRET = "agent-switch-spec-secret";
	const company = await db.company.create({
		data: { name, domain: `switched-off-${suffix}.test`.toLowerCase() },
		select: { id: true },
	});
	companyId = company.id;
	const contact = await db.contact.create({
		data: { email, firstName: "Switched" },
		select: { id: true },
	});
	contactId = contact.id;
});

afterEach(() => {
	restore(AGENT_SWITCH.variable, saved.switch);
});

afterAll(async () => {
	await clean();
	restore(AGENT_SWITCH.variable, saved.switch);
	restore("AGENT_BRIDGE_SECRET", saved.secret);
});

describe("with the CRM agent switched off", () => {
	it("queues no agent work", async () => {
		turnOff();

		expect(await agent.contactCreated(contactId, "a new contact")).toBe(false);

		expect(
			await db.agentTask.count({
				where: { OR: [{ companyId }, { contactId }] },
			}),
		).toBe(0);
	});

	it("refuses work that needs the agent with a clear 403", async () => {
		turnOff();

		await expect(
			agent.companyRequested(companyId, "a rep asked"),
		).rejects.toThrow(AGENT_SWITCH.offMessage);
		const refused = agent.contactCreated(contactId, "required", true);
		await expect(refused).rejects.toBeInstanceOf(ForbiddenException);
		await expect(refused).rejects.toThrow(AGENT_SWITCH.offMessage);
		expect(() => assertAgentEnabled()).toThrow(AGENT_SWITCH.offMessage);
	});

	it("never reaches the agent, even with a bridge secret", () => {
		turnOff();

		expect(bridge()).toBeNull();
		expect(agent.canReachAgent()).toBe(false);
	});

	it("refuses the agent routers with FORBIDDEN", async () => {
		turnOff();
		let reached = false;
		const opts = {
			next: async () => {
				reached = true;
				return { ok: true };
			},
		} as unknown as MiddlewareOptions;

		const refused = new AgentEnabledMiddleware().use(opts);
		await expect(refused).rejects.toBeInstanceOf(TRPCError);
		await expect(refused).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: AGENT_SWITCH.offMessage,
		});
		expect(reached).toBe(false);
	});
});

describe("with the CRM agent switched on", () => {
	it("queues work and lets the routers through", async () => {
		process.env[AGENT_SWITCH.variable] = AGENT_SWITCH.on;

		expect(await agent.companyRequested(companyId, "a rep asked")).toBe(true);
		expect(bridge()).not.toBeNull();
		expect(() => assertAgentEnabled()).not.toThrow();

		let reached = false;
		const opts = {
			next: async () => {
				reached = true;
				return { ok: true };
			},
		} as unknown as MiddlewareOptions;
		await new AgentEnabledMiddleware().use(opts);
		expect(reached).toBe(true);
	});
});
