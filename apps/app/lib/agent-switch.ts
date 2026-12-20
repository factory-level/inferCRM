import { AGENT_SWITCH, agentEnabled } from "@crm/env/agent";

export function agentSwitchRefusal(): Response | null {
	if (agentEnabled()) return null;
	return Response.json(
		{ error: AGENT_SWITCH.offMessage },
		{ status: 404, headers: { "cache-control": "no-store" } },
	);
}
