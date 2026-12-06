import {
	AGENT_CRM_PROCEDURES,
	type AgentCrmProcedure,
} from "@crm/auth/inferops-procedures";
import { isAutomated } from "./approval";

type AuthorityContext = {
	readonly session: {
		readonly auth: {
			readonly current: {
				readonly authenticator?: string;
				readonly principalId?: string;
				readonly principalType?: string;
				readonly attributes: Readonly<
					Record<string, string | readonly string[]>
				>;
			} | null;
		};
	};
};

export const CRM_REFUSAL =
	"Your company access does not permit this CRM operation.";

export function allowsCrmProcedure(
	ctx: AuthorityContext,
	path: AgentCrmProcedure,
): boolean {
	if (isAutomated(ctx.session)) return AGENT_CRM_PROCEDURES[path] === "query";
	const auth = ctx.session.auth.current;
	if (auth?.authenticator !== "crm-app") return false;
	const authority = auth.attributes?.crmAuthority;
	if (authority === "native") return true;
	if (authority !== "inferops") return false;
	const allowed = auth.attributes?.crmAllowed;
	return Array.isArray(allowed) ? allowed.includes(path) : allowed === path;
}
