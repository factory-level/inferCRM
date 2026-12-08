import { afterAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { AgentQueueService } from "../src/agent/agent-queue.service";
import type {
	AgentTriggerService,
	CrmEventInput,
} from "../src/agent/agent-trigger.service";
import { companyCreateInput } from "../src/companies/companies.contracts";
import { CompaniesService } from "../src/companies/companies.service";
import { COMPANY_CREATE } from "../src/companies/companies-config";
import type { FaviconService } from "../src/companies/favicon.service";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import type { FieldsService } from "../src/fields/fields.service";

const suffix = process.env.TEST_RUN_ID ?? "company-create-spec";
const domains = {
	lead: `lead-${suffix}.test`,
	plain: `plain-${suffix}.test`,
	blank: `blank-${suffix}.test`,
};
const events: CrmEventInput[] = [];

const agent = {
	companyCreated: async () => undefined,
	withCrmEvents: async <Result>(
		work: (
			tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
			emit: (input: CrmEventInput) => Promise<void>,
		) => Promise<Result>,
	) =>
		db.$transaction((tx) =>
			work(tx, async (input) => {
				events.push(input);
			}),
		),
} as unknown as AgentTriggerService;

const fields = {
	queueBackfillForNewRecord: async () => undefined,
} as unknown as FieldsService;

const favicon = {
	backfill: async () => false,
} as unknown as FaviconService;

const companies = new CompaniesService(
	db,
	agent,
	new AgentQueueService(db),
	favicon,
	new ActivityStampService(db),
	new ConversionService(db),
	fields,
);

async function clean() {
	const ids = (
		await db.company.findMany({
			where: { domain: { in: Object.values(domains) } },
			select: { id: true },
		})
	).map((company) => company.id);
	await db.agentTask.deleteMany({ where: { companyId: { in: ids } } });
	await db.company.deleteMany({ where: { id: { in: ids } } });
}

afterAll(clean);

const stored = (domain: string) =>
	db.company.findFirstOrThrow({
		where: { domain },
		select: { description: true, city: true, source: true },
	});

describe("creating a company", () => {
	it("stores a lead's description, city and source", async () => {
		await clean();
		const input = companyCreateInput.parse({
			name: "Harlow residence",
			domain: domains.lead,
			description:
				"  Panel upgrade, 200 A, 1968 house. Score 82: old panel, recent sale.  ",
			city: " Parksville ",
			source: "TRACKING",
		});
		await companies.create(input);
		expect(await stored(domains.lead)).toEqual({
			description:
				"Panel upgrade, 200 A, 1968 house. Score 82: old panel, recent sale.",
			city: "Parksville",
			source: "TRACKING",
		});
	});

	it("keeps the defaults when the fields are absent", async () => {
		await companies.create(
			companyCreateInput.parse({ name: "Plain", domain: domains.plain }),
		);
		expect(await stored(domains.plain)).toEqual({
			description: null,
			city: null,
			source: "MANUAL",
		});
	});

	it("stores a blank description and city as empty", async () => {
		await companies.create(
			companyCreateInput.parse({
				name: "Blank",
				domain: domains.blank,
				description: "   ",
				city: "",
			}),
		);
		expect(await stored(domains.blank)).toEqual({
			description: null,
			city: null,
			source: "MANUAL",
		});
	});

	it("refuses a description or city over its limit, and an unknown source", () => {
		expect(COMPANY_CREATE).toEqual({
			description: { maxLength: 2000 },
			city: { maxLength: 120 },
		});
		const base = { name: "Too long" };
		expect(
			companyCreateInput.safeParse({
				...base,
				description: "x".repeat(COMPANY_CREATE.description.maxLength + 1),
			}).success,
		).toBe(false);
		expect(
			companyCreateInput.safeParse({
				...base,
				description: "x".repeat(COMPANY_CREATE.description.maxLength),
			}).success,
		).toBe(true);
		expect(
			companyCreateInput.safeParse({
				...base,
				city: "x".repeat(COMPANY_CREATE.city.maxLength + 1),
			}).success,
		).toBe(false);
		expect(
			companyCreateInput.safeParse({ ...base, source: "WEBSITE" }).success,
		).toBe(false);
	});
});
