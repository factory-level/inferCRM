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
	pod: z
		.object({
			inferlab: appUrlSchema.optional(),
			inferos: appUrlSchema,
			work: appUrlSchema.optional(),
			workBySpace: z.record(z.string(), appUrlSchema).optional(),
			crm: appUrlSchema.optional(),
		})
		.nullable(),
});

export function spaceApps(
	apps: z.infer<typeof companyAppsSchema>,
	spaceId: string,
) {
	if (!apps.pod) return { name: apps.name, pod: null };
	const { workBySpace, ...pod } = apps.pod;
	if (pod.inferlab) {
		const url = new URL(pod.inferlab);
		url.searchParams.set("workspace", spaceId);
		pod.inferlab = url.href;
	}
	const os = new URL(pod.inferos);
	os.searchParams.set("space", spaceId);
	pod.inferos = os.href;
	pod.work = workBySpace === undefined ? pod.work : workBySpace[spaceId];
	return { name: apps.name, pod };
}
