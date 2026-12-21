import { AGENT_SWITCH, agentEnabled } from "@crm/env/agent";
import { ForbiddenException } from "@nestjs/common";

export function assertAgentEnabled(): void {
	if (!agentEnabled()) throw new ForbiddenException(AGENT_SWITCH.offMessage);
}
