import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import type { z } from "zod";
import { AgentQueueService } from "../src/agent/agent-queue.service";
import type { AgentTriggerService } from "../src/agent/agent-trigger.service";
import { companyListInput } from "../src/companies/companies.contracts";
import { CompaniesService } from "../src/companies/companies.service";
import type { FaviconService } from "../src/companies/favicon.service";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import { dealListInput } from "../src/deals/deals.contracts";
import { DealsService } from "../src/deals/deals.service";
import { FieldsService } from "../src/fields/fields.service";
import { withDiscardedCrmEvents } from "./agent-trigger.stub";

const suffix = process.env.TEST_RUN_ID ?? "deal-company-filter-spec";
const userId = `user-${suffix}`;
const keys = ["a", "b", "c"] as const;
const domains = keys.map((key) => `${key}-${suffix}.test`);

const agent = {
	withCrmEvents: withDiscardedCrmEvents,
} as unknown as AgentTriggerService;

const stamp = new ActivityStampService(db);
const conversion = new ConversionService(db);
const fields = new FieldsService(db, {
	fieldBackfill: async () => undefined,
} as never);
const deals = new DealsService(db, agent, stamp, conversion, fields);
const companyService = new CompaniesService(
	db,
	agent,
	new AgentQueueService(db),
	{ backfill: async () => undefined } as unknown as FaviconService,
	stamp,
	conversion,
	fields,
);

const ids = { a: "", b: "", c: "" };

function list(input: z.input<typeof dealListInput>) {
	return deals.list(
		dealListInput.parse({ q: suffix, sort: "name", dir: "asc", ...input }),
	);
}

const names = (rows: Array<{ name: string }>) =>
	rows.map((row) => row.name.replace(` ${suffix}`, ""));

async function clean() {
	await db.deal.deleteMany({ where: { company: { domain: { in: domains } } } });
	await db.company.deleteMany({ where: { domain: { in: domains } } });
	await db.user.deleteMany({ where: { id: userId } });
}

beforeAll(async () => {
	await clean();
	await db.user.create({
		data: {
			id: userId,
			name: "Filter Rep",
			email: `${userId}@example.test`,
			emailVerified: true,
		},
	});
	for (const key of keys) {
		const { id } = await db.company.create({
			data: {
				name: `Company ${key} ${suffix}`,
				domain: `${key}-${suffix}.test`,
			},
			select: { id: true },
		});
		ids[key] = id;
	}
	const fixture = [
		["a-one", "a"],
		["a-two", "a"],
		["b-one", "b"],
		["c-one", "c"],
	] as const;
	for (const [name, company] of fixture) {
		await deals.create({
			name: `${name} ${suffix}`,
			companyId: ids[company],
			ownerId: userId,
		});
	}
});

afterAll(clean);

describe("searching deals by company", () => {
	it("returns only the deals of the companies named", async () => {
		const one = await list({ company: [ids.a] });
		expect(names(one.rows)).toEqual(["a-one", "a-two"]);
		expect(one.total).toBe(2);

		const two = await list({ company: [ids.a, ids.c] });
		expect(names(two.rows)).toEqual(["a-one", "a-two", "c-one"]);
	});

	it("returns every deal when no company is named", async () => {
		const all = await list({});
		expect(names(all.rows)).toEqual(["a-one", "a-two", "b-one", "c-one"]);
	});

	it("returns nothing for a company with no deals here", async () => {
		const none = await list({ company: ["no-such-company"] });
		expect(none.rows).toEqual([]);
		expect(none.total).toBe(0);
	});

	it("refuses more than 50 companies", () => {
		const many = Array.from({ length: 51 }, (_, index) => `company-${index}`);
		expect(dealListInput.safeParse({ company: many }).success).toBe(false);
	});
});

describe("a company's detail", () => {
	const listed = async (id: string) => {
		const companies = await companyService.list(
			companyListInput.parse({ q: suffix }),
		);
		return companies.rows.find((row) => row.id === id);
	};

	it("counts and shows a deal only while it is active", async () => {
		const { rows } = await list({ company: [ids.a] });
		const deal = rows[0];
		if (!deal) throw new Error("The test needs the first deal.");
		const state = async () => {
			const company = await companyService.byId(ids.a);
			return {
				count: (await listed(ids.a))?.openDealCount,
				open: company.openPipeline.count,
				visible: company.deals.some((item) => item.id === deal.id),
			};
		};
		expect(await state()).toEqual({ count: 2, open: 2, visible: true });
		await deals.archive(deal.id);
		try {
			expect(await state()).toEqual({ count: 1, open: 1, visible: false });
			expect((await deals.byId(deal.id)).archivedAt).not.toBeNull();
		} finally {
			await deals.restore(deal.id);
		}
		expect(await state()).toEqual({ count: 2, open: 2, visible: true });
	});

	it("hides archived contacts without unlinking the primary contact", async () => {
		const { id } = await db.contact.create({
			data: { firstName: "Primary", companyId: ids.b },
			select: { id: true },
		});
		const state = async () => {
			const company = await companyService.byId(ids.b);
			return {
				count: (await listed(ids.b))?.contactCount,
				primary: company.primaryContactId,
				contacts: company.contacts.map((c) => c.id),
				linked: company.contactSections.flatMap((s) =>
					s.contacts.map((c) => c.id),
				),
			};
		};
		const active = { count: 1, primary: id, contacts: [id], linked: [id] };
		try {
			await db.company.update({
				where: { id: ids.b },
				data: { primaryContactId: id },
			});
			expect(await state()).toEqual(active);
			await db.contact.update({
				where: { id },
				data: { archivedAt: new Date() },
			});
			expect(await state()).toEqual({
				count: 0,
				primary: null,
				contacts: [],
				linked: [],
			});
			await db.contact.update({ where: { id }, data: { archivedAt: null } });
			expect(await state()).toEqual(active);
		} finally {
			await db.company.update({
				where: { id: ids.b },
				data: { primaryContactId: null },
			});
			await db.contact.delete({ where: { id } });
		}
	});

	it("says when its last activity was, or null before any", async () => {
		const at = new Date("2026-12-01T09:30:00.000Z");
		await db.company.update({
			where: { id: ids.a },
			data: { lastActivityAt: at },
		});
		await db.company.update({
			where: { id: ids.b },
			data: { lastActivityAt: null },
		});

		expect((await companyService.byId(ids.a))?.lastActivityAt).toBe(
			at.toISOString(),
		);
		expect((await companyService.byId(ids.b))?.lastActivityAt).toBeNull();
	});
});
