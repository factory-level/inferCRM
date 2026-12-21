import { validateInferopsSession } from "@crm/auth/inferops";
import {
	delegationAllowsRoute,
	type InferopsDelegation,
	InferopsDelegationError,
} from "@crm/auth/inferops-delegation";
import { canUseInferopsProcedure } from "@crm/auth/inferops-procedures";
import { restRouteOfMeta } from "@crm/validation/inferops-delegation";
import {
	parseRestIdempotencyInput,
	parseRestIdempotencyKey,
	REST_IDEMPOTENCY_HEADER,
} from "@crm/validation/rest-idempotency";
import { Injectable } from "@nestjs/common";
import { TRPCError } from "@trpc/server";
import type {
	MiddlewareOptions,
	MiddlewareResponse,
	TRPCMiddleware,
} from "nestjs-trpc";
import { withInferopsAuthority } from "../../auth/inferops-authority";
import { setRequestUserId } from "../../logging/request-context";
import type { AuthedTrpcContext, BaseTrpcContext } from "../context.types";
import { RestIdempotency } from "../rest-idempotency";

@Injectable()
export class AuthMiddleware implements TRPCMiddleware {
	constructor(private readonly idempotency: RestIdempotency) {}

	async use(opts: MiddlewareOptions): Promise<MiddlewareResponse> {
		const ctx = opts.ctx as BaseTrpcContext;
		if (ctx.delegation) return this.delegated(opts, ctx, ctx.delegation);
		const user = ctx.session?.user;

		if (!user) {
			throw new TRPCError({ code: "UNAUTHORIZED" });
		}

		const admission = await validateInferopsSession(
			ctx.session!.session.id,
			user.id,
		);
		if (
			admission &&
			!canUseInferopsProcedure(
				admission.role,
				opts.path,
				opts.type,
				admission.permissions,
				process.env.NODE_ENV === "development" &&
					Boolean(
						process.env.CRM_DEV_INSTANCE && process.env.AGENT_BRIDGE_SECRET,
					) &&
					/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.AGENT_URL ?? ""),
			)
		) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "Your company access does not permit this CRM operation.",
			});
		}
		setRequestUserId(user.id);

		const nextCtx: AuthedTrpcContext = { ...ctx, user };
		return admission
			? withInferopsAuthority(() => opts.next({ ctx: nextCtx }))
			: opts.next({ ctx: nextCtx });
	}

	private async delegated(
		opts: MiddlewareOptions,
		ctx: BaseTrpcContext,
		delegation: InferopsDelegation | InferopsDelegationError,
	): Promise<MiddlewareResponse> {
		if (delegation instanceof InferopsDelegationError)
			throw new TRPCError({
				code:
					delegation.status === "UNAUTHORIZED"
						? "UNAUTHORIZED"
						: "SERVICE_UNAVAILABLE",
				message: delegation.message,
			});
		if (
			!delegationAllowsRoute(delegation, restRouteOfMeta(opts.meta)) ||
			!canUseInferopsProcedure(
				delegation.role,
				opts.path,
				opts.type,
				delegation.permissions,
			)
		)
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "Your company access does not permit this CRM operation.",
			});
		setRequestUserId(delegation.user.id);
		const nextCtx: AuthedTrpcContext = { ...ctx, user: delegation.user };
		const run = () => withInferopsAuthority(() => opts.next({ ctx: nextCtx }));
		const header = ctx.req?.headers[REST_IDEMPOTENCY_HEADER];
		if (opts.type !== "mutation" || header === undefined) return run();
		const key = parseRestIdempotencyKey(header);
		if (key === null)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message:
					"Idempotency-Key must be 1 to 200 letters, digits, '.', '_', ':' or '-'.",
			});
		return this.idempotency.run(
			{
				userId: delegation.user.id,
				key,
				operation: opts.path,
				input: parseRestIdempotencyInput(await opts.getRawInput()),
			},
			run,
		);
	}
}
