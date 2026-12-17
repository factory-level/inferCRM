import { z } from "zod";

export const inferopsCrmPermissions = [
	"crm:manage",
	"member:read",
	"crm-company:read",
	"crm-company:create",
	"crm-company:update",
	"crm-company:archive",
	"crm-contact:read",
	"crm-contact:create",
	"crm-contact:update",
	"crm-contact:archive",
	"crm-deal:read",
	"crm-deal:create",
	"crm-deal:update",
	"crm-deal:archive",
] as const;
export type InferopsCrmPermission = (typeof inferopsCrmPermissions)[number];
export type InferopsCrmDecisions = Readonly<
	Record<InferopsCrmPermission, boolean>
>;
const effectivePermissions = z.object({
	workspaceId: z.string(),
	role: z.string(),
	assumed: z.literal(false),
	decisions: z.array(
		z.object({
			permission: z.enum(inferopsCrmPermissions),
			allowed: z.boolean(),
		}),
	),
});
export function inferopsCrmDecisionsSchema(spaceId: string, role: string) {
	return effectivePermissions.transform((result): InferopsCrmDecisions => {
		if (
			result.workspaceId !== spaceId ||
			result.role !== role ||
			result.decisions.length !== inferopsCrmPermissions.length ||
			new Set(result.decisions.map((d) => d.permission)).size !==
				inferopsCrmPermissions.length
		)
			throw new Error(
				"Company permission decisions do not match this CRM Space and role.",
			);
		return Object.freeze(
			Object.fromEntries(
				result.decisions.map((d) => [d.permission, d.allowed]),
			) as Record<InferopsCrmPermission, boolean>,
		);
	});
}
