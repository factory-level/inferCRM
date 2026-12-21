import { afterAll } from "bun:test";
import { AGENT_SWITCH } from "@crm/env/agent";

process.env[AGENT_SWITCH.variable] ??= AGENT_SWITCH.on;

afterAll(async () => {
	if (!process.env.DATABASE_URL) return;
	const { db } = await import("@crm/db");
	await db.$disconnect();
});
