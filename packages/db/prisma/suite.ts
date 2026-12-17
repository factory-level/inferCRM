import type { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_STAGE_IDS } from "../src/pipeline";

const cases = [
	{
		key: "electrical",
		prefix: "c1",
		database: "fieldops",
		company: "Brightwire Facilities",
		contact: "Avery",
		enquiry: "EV charger installation enquiry",
		context:
			"Fictional depot customer requests two EV chargers. Commercial scope excludes installation authorization. Panel photograph is missing and supply capacity remains unverified.",
	},
	{
		key: "drone",
		prefix: "c2",
		database: "suite_drone",
		company: "North Warehouse Estates",
		contact: "Morgan",
		enquiry: "North roof inspection enquiry",
		context:
			"Fictional property manager requests a roof condition survey. Access contact is unconfirmed and weather evidence is absent. Readiness review does not authorize flight execution.",
	},
	{
		key: "events",
		prefix: "c3",
		database: "suite_events",
		company: "Autumn Summit Partners",
		contact: "Taylor",
		enquiry: "Company summit coordination enquiry",
		context:
			"Fictional summit customer requests venue and vendor coordination. AV setup overlaps the keynote and transport confirmation is missing. No supplier commitment or payment is authorized.",
	},
	{
		key: "electronics",
		prefix: "c4",
		database: "suite_electronics",
		company: "Recorder Habitboard Studio",
		contact: "Jordan",
		enquiry: "Recorder and habitboard prototype enquiry",
		context:
			"Fictional prototype team prepares for Kickstarter planning. Claimed battery life lacks bench-test support. No campaign claim, launch, shipment or supplier order is approved.",
	},
] as const;

export function suiteFixture(env: NodeJS.ProcessEnv) {
	const item = cases.find(
		(candidate) =>
			env.INFEROPS_SPACE_ID ===
			`00000000-0000-4000-8000-00000000${candidate.prefix}00`,
	);
	const url = new URL(env.DATABASE_URL ?? "http://invalid");
	if (
		env.CRM_LOCAL_SUITE_SEED !== "1" ||
		env.NODE_ENV !== "development" ||
		env.K_SERVICE ||
		env.VERCEL ||
		env.INFERLAB_TENANT_ID !== "00000000-0000-4000-8000-000000000001" ||
		!item ||
		url.search ||
		url.hash ||
		!["postgres:", "postgresql:"].includes(url.protocol) ||
		!["127.0.0.1", "localhost"].includes(url.hostname) ||
		!new RegExp(`^/crm_[0-9]+_${item.database}$`).test(url.pathname)
	)
		throw new Error(
			"Suite fixtures require an explicit local development Space and its own CRM database.",
		);
	return {
		...item,
		databaseName: url.pathname.slice(1),
		id: (suffix: string) =>
			`00000000-0000-4000-8000-00000000${item.prefix}${suffix}`,
	};
}

export async function seedLocalSuite(db: PrismaClient, env: NodeJS.ProcessEnv) {
	const item = suiteFixture(env);
	const [actual] = await db.$queryRaw<
		{ name: string }[]
	>`SELECT current_database() AS name`;
	if (actual?.name !== item.databaseName)
		throw new Error(
			"Connected CRM database differs from the suite fixture target.",
		);
	await db.$transaction(async (tx) => {
		await tx.user.upsert({
			where: { id: item.id("60") },
			update: {},
			create: {
				id: item.id("60"),
				name: "Suite record custodian",
				email: `suite-${item.key}-custodian@example.test`,
				emailVerified: false,
			},
		});
		await tx.company.upsert({
			where: { id: item.id("61") },
			update: {},
			create: {
				id: item.id("61"),
				name: item.company,
				description: item.context,
				ownerId: item.id("60"),
				enrichmentStatus: "SKIPPED",
			},
		});
		await tx.contact.upsert({
			where: { id: item.id("62") },
			update: {},
			create: {
				id: item.id("62"),
				firstName: item.contact,
				lastName: "Example",
				email: `${item.key}-contact@example.test`,
				title: "Customer liaison",
				companyId: item.id("61"),
				ownerId: item.id("60"),
				enrichmentStatus: "SKIPPED",
			},
		});
		await tx.deal.upsert({
			where: { id: item.id("63") },
			update: {},
			create: {
				id: item.id("63"),
				name: item.enquiry,
				description: item.context,
				companyId: item.id("61"),
				ownerId: item.id("60"),
				stageId: DEFAULT_STAGE_IDS.demoBooked,
			},
		});
	});
	console.log(
		`Seeded local ${item.key} CRM case without changing existing records.`,
	);
}
