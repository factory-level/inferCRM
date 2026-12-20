import { AGENT_SWITCH, agentEnabled } from "@crm/env/agent";
import { Injectable } from "@nestjs/common";
import { TRPCError } from "@trpc/server";
import type {
	MiddlewareOptions,
	MiddlewareResponse,
	TRPCMiddleware,
} from "nestjs-trpc";

@Injectable()
export class AgentEnabledMiddleware implements TRPCMiddleware {
	async use(opts: MiddlewareOptions): Promise<MiddlewareResponse> {
		if (!agentEnabled()) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: AGENT_SWITCH.offMessage,
			});
		}
		return opts.next();
	}
}
