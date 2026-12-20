export const AGENT_SWITCH = {
	variable: "CRM_AGENT_ENABLED",
	on: "1",
	offMessage:
		"The CRM agent is turned off for this install. Set CRM_AGENT_ENABLED=1 to turn it on.",
} as const;

export function agentEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env[AGENT_SWITCH.variable]?.trim() === AGENT_SWITCH.on;
}
