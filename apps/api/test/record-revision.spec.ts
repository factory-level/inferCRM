import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { DEFAULT_STAGE_IDS } from "@crm/db/pipeline";
import { PreconditionFailedException } from "@nestjs/common";
import { TRPCError } from "@trpc/server";
import type { MiddlewareOptions } from "nestjs-trpc";
import { AgentQueueService } from "../src/agent/agent-queue.service";
import type { AgentTriggerService } from "../src/agent/agent-trigger.service";
import { CompaniesService } from "../src/companies/companies.service";
import { CompanyDirectoryService } from "../src/companies/company-directory.service";
import type { FaviconService } from "../src/companies/favicon.service";
import { ContactsService } from "../src/contacts/contacts.service";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import { DealsService } from "../src/deals/deals.service";
import { FieldsService } from "../src/fields/fields.service";
import { DomainErrorMiddleware } from "../src/trpc/middlewares/domain-error.middleware";
import { withDiscardedCrmEvents } from "./agent-trigger.stub";

const suffix = process.env.TEST_RUN_ID ?? "record-revision-spec";
const userId = `user-${suffix}`;
const domain = `revision-${suffix}.test`;
const fieldKey = `revision_${suffix.replace(/[^a-z0-9]/gi, "_")}`;

const agent = {
	contactCreated: async () => true,
	companyCreated: async () => undefined,
	companyRequested: async () => true,
	withCrmEvents: withDiscardedCrmEvents,
} as unknown as AgentTriggerService;

const stamp = new ActivityStampService(db);
const conversion = new ConversionService(db);
const queue = new AgentQueueService(db);
const fields = new FieldsService(db, agent);
const companies = new CompaniesService(
	db,
	agent,
	queue,
	{ backfill: async () => undefined } as unknown as FaviconService,
	stamp,
	conversion,
	fields,
);
const contacts = new ContactsService(
	db,
	new CompanyDirectoryService(agent),
	agent,
	queue,
	stamp,
	fields,
);
const deals = new DealsService(db, agent, stamp, conversion, fields);

const ids = { company: "", contact: "", deal: "" };

const refusal = (noun: string) =>
	new PreconditionFailedException(
		`This ${noun} changed since you read it. Read it again.`,
	);

async function clean() {
	await db.deal.deleteMany({ where: { company: { domain } } });
	await db.contact.deleteMany({ where: { email: { endsWith: `@${domain}` } } });
	await db.company.deleteMany({ where: { domain } });
	await db.fieldDefinition.deleteMany({ where: { key: fieldKey } });
	await db.user.deleteMany({ where: { id: userId } });
}

const later = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeAll(async () => {
	await clean();
	await db.user.create({
		data: {
			id: userId,
			name: "Revision Rep",
			email: `${userId}@example.test`,
			emailVerified: true,
		},
	});
	await db.fieldDefinition.create({
		data: {
			entity: "COMPANY",
			key: fieldKey,
			label: "Revision note",
			type: "TEXT",
			position: 9999,
		},
	});
	ids.company = (
		await db.company.create({
			data: { name: `Revision ${suffix}`, domain },
			select: { id: true },
		})
	).id;
	ids.contact = (
		await db.contact.create({
			data: {
				firstName: "Rev",
				email: `rev@${domain}`,
				companyId: ids.company,
			},
			select: { id: true },
		})
	).id;
	ids.deal = (
		await deals.create({
			name: `Revision deal ${suffix}`,
			companyId: ids.company,
			ownerId: userId,
		})
	).id;
});

afterAll(clean);

describe("a record's revision", () => {
	it("applies an update sent with the revision just read, and gives a new one", async () => {
		const before = await companies.byId(ids.company);
		await later();
		await companies.update(
			ids.company,
			{ description: "fresh" },
			before.revision,
		);

		const after = await companies.byId(ids.company);
		expect(after.description).toBe("fresh");
		expect(after.revision).not.toBe(before.revision);
	});

	it("refuses an update sent with a stale revision, and changes nothing", async () => {
		const stale = (await companies.byId(ids.company)).revision;
		await later();
		await companies.update(ids.company, { description: "someone else" });

		await expect(
			companies.update(ids.company, { description: "mine" }, stale),
		).rejects.toThrow(refusal("company"));
		expect((await companies.byId(ids.company)).description).toBe(
			"someone else",
		);
	});

	it("is bumped on the record when only a custom field value changes", async () => {
		const before = await companies.byId(ids.company);
		await later();
		await db.$transaction((tx) =>
			fields.applyValues(tx, "COMPANY", ids.company, { [fieldKey]: "noted" }),
		);

		const after = await companies.byId(ids.company);
		expect(after.revision).not.toBe(before.revision);
		await expect(
			companies.update(ids.company, { description: "late" }, before.revision),
		).rejects.toThrow(refusal("company"));
	});

	it("lets only one of two concurrent updates with the same revision apply", async () => {
		const revision = (await companies.byId(ids.company)).revision;
		await later();

		const results = await Promise.allSettled([
			companies.update(ids.company, { description: "first" }, revision),
			companies.update(ids.company, { description: "second" }, revision),
		]);

		const applied = results.filter((result) => result.status === "fulfilled");
		const refused = results.filter((result) => result.status === "rejected");
		expect(applied).toHaveLength(1);
		expect(refused).toHaveLength(1);
		expect(
			refused[0]?.status === "rejected" ? refused[0].reason : null,
		).toBeInstanceOf(PreconditionFailedException);
	});

	it("leaves an update without a revision as it was", async () => {
		await companies.update(ids.company, { description: "anyway" });
		expect((await companies.byId(ids.company)).description).toBe("anyway");
	});

	it("guards a contact's update the same way", async () => {
		const stale = (await contacts.byId(ids.contact)).revision;
		await later();
		await contacts.update(ids.contact, { title: "Buyer" });

		await expect(
			contacts.update(ids.contact, { title: "Champion" }, stale),
		).rejects.toThrow(refusal("contact"));

		const fresh = (await contacts.byId(ids.contact)).revision;
		await contacts.update(ids.contact, { title: "Champion" }, fresh);
		expect((await contacts.byId(ids.contact)).title).toBe("Champion");
	});

	it("guards a deal's update and its stage move the same way", async () => {
		const stale = (await deals.byId(ids.deal)).revision;
		await later();
		await deals.update(ids.deal, { description: "changed" });

		await expect(
			deals.update(ids.deal, { description: "mine" }, stale),
		).rejects.toThrow(refusal("deal"));
		await expect(
			deals.setStage(
				{
					id: ids.deal,
					stageId: DEFAULT_STAGE_IDS.qualifiedToBuy,
					expectedRevision: stale,
				},
				userId,
			),
		).rejects.toThrow(refusal("deal"));

		const fresh = (await deals.byId(ids.deal)).revision;
		await deals.setStage(
			{
				id: ids.deal,
				stageId: DEFAULT_STAGE_IDS.qualifiedToBuy,
				expectedRevision: fresh,
			},
			userId,
		);
		expect((await deals.byId(ids.deal)).stage.id).toBe(
			DEFAULT_STAGE_IDS.qualifiedToBuy,
		);
	});

	it("answers a stale revision as PRECONDITION_FAILED on the API", async () => {
		const middleware = new DomainErrorMiddleware();
		const failed = {
			ok: false,
			error: new TRPCError({
				code: "INTERNAL_SERVER_ERROR",
				cause: refusal("deal"),
			}),
		};

		await expect(
			middleware.use({
				next: async () => failed,
			} as unknown as MiddlewareOptions),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: "This deal changed since you read it. Read it again.",
		});
	});
});
