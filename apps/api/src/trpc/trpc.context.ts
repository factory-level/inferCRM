import { API_KEY_HEADER } from "@crm/auth/api-keys";
import { auth } from "@crm/auth/auth";
import {
	bearerToken,
	type InferopsDelegation,
	InferopsDelegationError,
	inferopsDelegationsEnabled,
	resolveInferopsDelegation,
} from "@crm/auth/inferops-delegation";
import { Injectable } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";
import type { ContextOptions, TRPCContext } from "nestjs-trpc";
import type { BaseTrpcContext } from "./context.types";

export async function createBaseTrpcContext(
	req: Request | undefined,
): Promise<BaseTrpcContext> {
	const bearer = bearerToken(req?.headers.authorization);
	if (req && bearer) {
		if (!inferopsDelegationsEnabled() || req.headers[API_KEY_HEADER])
			return {
				req,
				session: null,
				delegation: new InferopsDelegationError(
					"UNAUTHORIZED",
					"This CRM does not accept bearer tokens here.",
				),
			};
		let delegation: InferopsDelegation | InferopsDelegationError;
		try {
			delegation = await resolveInferopsDelegation(bearer);
		} catch (error) {
			delegation =
				error instanceof InferopsDelegationError
					? error
					: new InferopsDelegationError(
							"SERVICE_UNAVAILABLE",
							"Company delegation checks are unavailable.",
						);
		}
		return { req, session: null, delegation };
	}
	const session = req
		? await auth.api
				.getSession({ headers: fromNodeHeaders(req.headers) })
				.catch(() => null)
		: null;
	return { req, session };
}

@Injectable()
export class TrpcContext implements TRPCContext {
	async create(opts: ContextOptions): Promise<BaseTrpcContext> {
		const req = "req" in opts ? opts.req : undefined;
		return createBaseTrpcContext(req);
	}
}
