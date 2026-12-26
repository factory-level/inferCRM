import { ForbiddenException } from "@nestjs/common";
import type { AuthedTrpcContext } from "../trpc/context.types";

export function primaryCompanyScope(ctx: AuthedTrpcContext, id: string) {
	const grant = ctx.delegation;
	const scope = grant && !(grant instanceof Error) ? grant.primaryRead : null;
	if (scope?.resource !== "company" || scope.companyId !== id)
		throw new ForbiddenException(
			"This company read is outside the delegation.",
		);
	return scope;
}

export function primaryContactScope(ctx: AuthedTrpcContext, id: string) {
	const grant = ctx.delegation;
	const scope = grant && !(grant instanceof Error) ? grant.primaryRead : null;
	if (scope?.resource !== "contact" || scope.contactId !== id)
		throw new ForbiddenException(
			"This contact read is outside the delegation.",
		);
	return scope;
}
