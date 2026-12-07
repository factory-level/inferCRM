import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import type { z } from "zod";
import type { AgentTriggerService } from "../src/agent/agent-trigger.service";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import { dealListInput } from "../src/deals/deals.contracts";
import { DealsService } from "../src/deals/deals.service";
import { FieldsService } from "../src/fields/fields.service";
import { withDiscardedCrmEvents } from "./agent-trigger.stub";

const suffix = process.env.TEST_RUN_ID ?? "deal-created-range-spec";
const userId = `user-${suffix}`;
const domain = `createdrange-${suffix}.test`;

const agent = {
	withCrmEvents: withDiscardedCrmEvents,
} as unknown as AgentTriggerService;

const deals = new DealsService(
	db,
	agent,
	new ActivityStampService(db),
	new ConversionService(db),
	new FieldsService(db, { fieldBackfill: async () => undefined } as never),
);

const FROM = "2026-11-01T00:00:00.000Z";
const TO = "2026-12-01T00:00:00.000Z";

/** Each deal's name and when it was created; `archived` deals are archived too. */
const FIXTURE = [
	{ name: "before", createdAt: "2026-10-31T23:59:59.999Z" },
	{ name: "at-from", createdAt: FROM },
	{ name: "mid", createdAt: "2026-11-15T12:00:00.000Z" },
	{
		name: "mid-archived",
		createdAt: "2026-11-16T12:00:00.000Z",
		archived: true,
	},
	{ name: "last-ms", createdAt: "2026-11-30T23:59:59.999Z" },
	{ name: "at-to", createdAt: TO },
] as const;

/** A search for this spec's deals only, through the contract a REST caller goes through. */
function list(input: z.input<typeof dealListInput>) {
	return deals.list(
		dealListInput.parse({
			q: suffix,
			sort: "createdAt",
			dir: "desc",
			...input,
		}),
	);
}

const names = (rows: Array<{ name: string }>) =>
	rows.map((row) => row.name.replace(` ${suffix}`, ""));

async function clean() {
	await db.deal.deleteMany({ where: { company: { domain } } });
	await db.company.deleteMany({ where: { domain } });
	await db.user.deleteMany({ where: { id: userId } });
}

beforeAll(async () => {
	await clean();
	await db.user.create({
		data: {
			id: userId,
			name: "Range Rep",
			email: `${userId}@example.test`,
			emailVerified: true,
		},
	});
	const company = await db.company.create({
		data: { name: `Range Co ${suffix}`, domain },
		select: { id: true },
	});
	for (const deal of FIXTURE) {
		const { id } = await deals.create({
			name: `${deal.name} ${suffix}`,
			companyId: company.id,
			ownerId: userId,
		});
		await db.deal.update({
			where: { id },
			data: {
				createdAt: new Date(deal.createdAt),
				archivedAt: "archived" in deal ? new Date(deal.createdAt) : null,
			},
		});
	}
});

afterAll(clean);

describe("searching deals by when they were created", () => {
	it("keeps createdFrom inclusive and createdTo exclusive, newest first", async () => {
		const result = await list({ createdFrom: FROM, createdTo: TO });

		expect(names(result.rows)).toEqual(["last-ms", "mid", "at-from"]);
		expect(result.total).toBe(3);
	});

	it("counts the facets within the range too", async () => {
		const ranged = await list({ createdFrom: FROM, createdTo: TO });
		expect(ranged.facetCounts.owner).toEqual({ [userId]: 3 });

		const plain = await list({});
		expect(plain.facetCounts.owner).toEqual({ [userId]: 5 });
	});

	it("counts the range in total, whatever the page size", async () => {
		const result = await list({
			createdFrom: FROM,
			createdTo: TO,
			pageSize: 1,
		});

		expect(result.rows).toHaveLength(1);
		expect(result.total).toBe(3);
	});

	it("applies the range to archived deals the same way", async () => {
		const result = await list({
			createdFrom: FROM,
			createdTo: TO,
			archived: true,
		});

		expect(names(result.rows)).toEqual(["mid-archived"]);
		expect(result.total).toBe(1);
	});

	it("takes either bound alone", async () => {
		expect(
			names((await list({ createdFrom: "2026-11-30T00:00:00Z" })).rows),
		).toEqual(["at-to", "last-ms"]);
		expect(names((await list({ createdTo: FROM })).rows)).toEqual(["before"]);
	});

	it("echoes the range it applied, normalized, and nothing without one", async () => {
		const ranged = await list({
			createdFrom: "2026-11-01T01:00:00+01:00",
			createdTo: TO,
		});
		expect(ranged.createdRange).toEqual({ from: FROM, to: TO });
		expect(ranged.total).toBe(3);

		const open = await list({ createdFrom: FROM });
		expect(open.createdRange).toEqual({ from: FROM, to: null });

		const plain = await list({});
		expect(plain.createdRange).toBeUndefined();
		expect(names(plain.rows)).toEqual([
			"at-to",
			"last-ms",
			"mid",
			"at-from",
			"before",
		]);
		expect(plain.total).toBe(5);
	});

	it("refuses a backwards range and a date that isn't an instant", () => {
		for (const bad of [
			{ createdFrom: TO, createdTo: FROM },
			{ createdFrom: "2026-11-01" },
			{ createdTo: "yesterday" },
		]) {
			expect(dealListInput.safeParse(bad).success).toBe(false);
		}
	});

	it("reads equal bounds as an empty range: no rows, a total of 0, the range echoed", async () => {
		expect(
			dealListInput.safeParse({ createdFrom: FROM, createdTo: FROM }).success,
		).toBe(true);

		const empty = await list({ createdFrom: FROM, createdTo: FROM });

		expect(empty.rows).toEqual([]);
		expect(empty.total).toBe(0);
		expect(empty.createdRange).toEqual({ from: FROM, to: FROM });
	});
});
