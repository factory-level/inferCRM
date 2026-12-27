import { z } from "zod";
import { parse } from "./index";

export const INFEROPS_DELEGATION_INTROSPECT_PATH =
	"/auth/delegations/introspect";

export const INFEROPS_DELEGATION_HEADERS = {
	connection: "x-infercrm-connection",
	timestamp: "x-infercrm-timestamp",
	signature: "x-infercrm-signature",
} as const;

const reference = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const pairedCompany = z.strictObject({
	crmConnectionId: z.uuid(),
	instanceId: reference,
	generation: z.int().positive(),
	companyId: reference,
});

export const primaryReadScope = z.discriminatedUnion("resource", [
	pairedCompany.extend({
		resource: z.literal("company"),
		contactRead: z.boolean(),
	}),
	pairedCompany.extend({
		resource: z.literal("contact"),
		contactId: reference,
		relationshipRevision: z.int().nonnegative(),
	}),
]);
export type PrimaryReadScope = z.infer<typeof primaryReadScope>;

export const inferopsDelegationIntrospection = z.discriminatedUnion("active", [
	z.object({ active: z.literal(false) }),
	z.object({
		active: z.literal(true),
		sub: z.string().min(1),
		tenantId: z.string().min(1),
		spaceId: z.string().min(1),
		connectionId: z.string().min(1),
		scopeVersion: z.number().int().positive(),
		reads: z.array(z.string()),
		writes: z.array(z.string()),
		expiresAt: z.iso.datetime({ offset: true }),
		role: z.string(),
		primaryRead: primaryReadScope.optional(),
		decisions: z.array(
			z.object({ permission: z.string(), allowed: z.boolean() }),
		),
	}),
]);

export type InferopsDelegationIntrospection = z.infer<
	typeof inferopsDelegationIntrospection
>;

export function parseInferopsDelegationIntrospection(
	value: unknown,
): InferopsDelegationIntrospection {
	return parse(
		inferopsDelegationIntrospection,
		value,
		"InferOps delegation introspection",
	);
}

const restRouteMeta = z.object({
	openapi: z.object({
		method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
		path: z.string().startsWith("/"),
	}),
});

export function restRouteOfMeta(meta: unknown): string | null {
	const parsed = restRouteMeta.safeParse(meta);
	return parsed.success
		? `${parsed.data.openapi.method} ${parsed.data.openapi.path}`
		: null;
}
