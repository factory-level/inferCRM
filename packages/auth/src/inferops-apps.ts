import { z } from "zod";

const appUrlSchema = z
	.string()
	.url()
	.refine((value) => {
		const url = new URL(value);
		return (
			!url.username &&
			!url.password &&
			(url.protocol === "https:" ||
				(url.protocol === "http:" &&
					["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
		);
	});
export const companyAppsSchema = z.object({
	tenantId: z.string(),
	name: z.string(),
	spaces: z
		.array(z.object({ spaceId: z.string(), spaceName: z.string() }))
		.default([]),
	activeSpaceId: z.string().nullable().optional(),
	pod: z
		.object({
			inferlab: appUrlSchema.optional(),
			inferos: appUrlSchema,
			work: appUrlSchema.optional(),
			workBySpace: z.record(z.string(), appUrlSchema).optional(),
			crm: appUrlSchema.optional(),
			crmBySpace: z.record(z.string(), appUrlSchema).optional(),
		})
		.nullable(),
});
export type CompanyApps = z.infer<typeof companyAppsSchema>;

export type SpaceChoice = { id: string; name: string };

function withSpace(href: string, spaceId: string) {
	const url = new URL(href);
	url.searchParams.set("space", spaceId);
	return url.href;
}

function granted(apps: CompanyApps, spaceId: string) {
	return apps.spaces.some((space) => space.spaceId === spaceId);
}

export function spaceApps(apps: CompanyApps, spaceId: string) {
	const spaces: SpaceChoice[] = apps.spaces.map((space) => ({
		id: space.spaceId,
		name: space.spaceName,
	}));
	const active =
		apps.activeSpaceId && granted(apps, apps.activeSpaceId)
			? (spaces.find((space) => space.id === apps.activeSpaceId) ?? null)
			: null;
	const own = spaces.find((space) => space.id === spaceId) ?? null;
	if (!apps.pod) return { name: apps.name, pod: null, spaces, own, active };
	const { workBySpace, crmBySpace: _crm, ...pod } = apps.pod;
	if (pod.inferlab) pod.inferlab = withSpace(pod.inferlab, spaceId);
	pod.inferos = withSpace(pod.inferos, spaceId);
	pod.work = workBySpace === undefined ? pod.work : workBySpace[spaceId];
	return { name: apps.name, pod, spaces, own, active };
}

export type CrmSwitchPlan =
	| { kind: "here" }
	| { kind: "crm"; url: string }
	| { kind: "unavailable"; spaceName: string; inferlab: string | null };

export function crmSwitchPlan(
	apps: CompanyApps,
	target: string,
	ownSpaceId: string,
): CrmSwitchPlan {
	if (target === ownSpaceId) return { kind: "here" };
	const space = apps.spaces.find((entry) => entry.spaceId === target);
	const crm = space ? apps.pod?.crmBySpace?.[target] : undefined;
	if (crm) return { kind: "crm", url: crm };
	return {
		kind: "unavailable",
		spaceName: space?.spaceName ?? "That Space",
		inferlab:
			space && apps.pod?.inferlab ? withSpace(apps.pod.inferlab, target) : null,
	};
}
