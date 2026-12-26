import { describe, expect, it } from "bun:test";
import type { Prisma } from "@crm/db";
import {
	PRIMARY_CONTACT_EVENT,
	primaryContactPayload,
} from "@crm/validation/inferops-webhook";

const optedIn = process.env.CRM_PRIMARY_OUTBOX_TEST === "1";

function disposableDatabase(mode?: string, database?: string) {
	if (mode !== "test" || !database || !URL.canParse(database)) return false;
	const url = new URL(database);
	if (
		!["postgres:", "postgresql:"].includes(url.protocol) ||
		!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
		!/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname) ||
		url.hash
	)
		return false;
	for (const [key, value] of url.searchParams) {
		if (url.searchParams.getAll(key).length !== 1) return false;
		if (key === "schema" && value === "public") continue;
		if (key === "host" && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(value))
			continue;
		return false;
	}
	return true;
}

if (
	optedIn &&
	!disposableDatabase(process.env.NODE_ENV, process.env.TEST_DATABASE_URL)
) {
	throw new Error(
		"Use a local TEST_DATABASE_URL ending in _test with NODE_ENV=test.",
	);
}

describe("Primary contact test database guard", () => {
	it("allows local test databases", () => {
		expect(
			disposableDatabase(
				"test",
				"postgresql://localhost/crm_test?schema=public",
			),
		).toBe(true);
		expect(
			disposableDatabase("test", "postgres://127.0.0.1/crm_test?host=/tmp/pg"),
		).toBe(true);
	});
	it("refuses live mode, remote targets, connection overrides and other database names", () => {
		expect(
			disposableDatabase("production", "postgresql://localhost/crm_test"),
		).toBe(false);
		for (const target of [
			undefined,
			"invalid",
			"postgresql://remote.invalid/crm_test",
			"postgresql://localhost/crm",
			"postgresql://localhost/crm_test?host=remote.invalid",
			"postgresql://localhost/crm_test?host=/tmp/pg&host=remote.invalid",
			"postgresql://localhost/crm_test?dbname=crm",
			"postgresql://localhost/crm_test?schema=other",
		])
			expect(disposableDatabase("test", target)).toBe(false);
	});
});

type Tx = Prisma.TransactionClient;
type Fixture = {
	tx: Tx;
	company: string;
	other: string;
	first: string;
	second: string;
};

async function deliveries(tx: Tx, id: string) {
	const rows = await tx.webhookDelivery.findMany({
		where: {
			event: PRIMARY_CONTACT_EVENT,
			payload: { path: ["data", "companyId"], equals: id },
		},
	});
	return rows
		.map((row) => {
			const parsed = primaryContactPayload.parse(row.payload);
			expect(parsed.id).toBe(row.id);
			expect(row.event).toBe(parsed.type);
			expect(row.status).toBe("PENDING");
			return parsed;
		})
		.sort((a, b) => a.data.relationshipRevision - b.data.relationshipRevision);
}

type Pairing = "enabled" | "disabled" | "absent";

async function installBinding(tx: Tx, pairing: Pairing) {
	const installed = await tx.primaryWebhookBinding.findUnique({
		where: { id: 1 },
		select: { id: true },
	});
	if (installed)
		throw new Error("This database already has a webhook binding.");
	if (pairing === "absent") return;
	await tx.primaryWebhookBinding.create({
		data: {
			id: 1,
			connectionId: crypto.randomUUID(),
			instanceId: crypto.randomUUID(),
			tenantId: crypto.randomUUID(),
			spaceId: crypto.randomUUID(),
			environmentId: "local",
			generation: 1,
			enabled: pairing === "enabled",
		},
	});
}

async function isolated(
	run: (data: Fixture) => Promise<void>,
	pairing: Pairing = "enabled",
) {
	const { db } = await import("@crm/db");
	const rollback = new Error("test rollback");
	let target = "";
	try {
		await db.$transaction(async (tx) => {
			await installBinding(tx, pairing);
			const company = await tx.company.create({
				data: { name: "Synthetic company" },
			});
			target = company.id;
			const other = await tx.company.create({
				data: { name: "Synthetic company" },
			});
			const first = await tx.contact.create({
				data: { companyId: target, firstName: "Synthetic", lastName: "First" },
			});
			const second = await tx.contact.create({
				data: { companyId: target, firstName: "Synthetic", lastName: "Second" },
			});
			expect(await deliveries(tx, target)).toHaveLength(0);
			await run({
				tx,
				company: target,
				other: other.id,
				first: first.id,
				second: second.id,
			});
			throw rollback;
		});
	} catch (error) {
		if (error !== rollback) throw error;
	}
	expect(target).not.toBe("");
	expect(
		await db.webhookDelivery.count({
			where: { payload: { path: ["data", "companyId"], equals: target } },
		}),
	).toBe(0);
	expect(await db.company.count({ where: { id: target } })).toBe(0);
}

describe.skipIf(!optedIn)("Primary contact transactional outbox", () => {
	it("rejects an existing binding without using it", async () => {
		await isolated(async ({ tx }) => {
			await expect(installBinding(tx, "enabled")).rejects.toThrow(
				"already has a webhook binding",
			);
		}, "disabled");
	});

	for (const pairing of ["absent", "disabled"] as const) {
		it(`keeps the primary relationship across archive, restore and employer moves with the binding ${pairing}`, async () => {
			await isolated(async ({ tx, company, other, first }) => {
				const verify = async () => {
					const row = await tx.company.findUniqueOrThrow({
						where: { id: company },
					});
					expect(row.primaryContactId).toBe(first);
					expect(row.primaryContactRevision).toBe(1);
					expect(await deliveries(tx, company)).toHaveLength(0);
				};
				await tx.company.update({
					where: { id: company },
					data: { primaryContactId: first },
				});
				for (const archivedAt of [new Date(), null]) {
					await tx.contact.update({
						where: { id: first },
						data: { archivedAt },
					});
					await verify();
				}
				for (const archivedAt of [new Date(), null]) {
					await tx.company.update({
						where: { id: company },
						data: { archivedAt },
					});
					await verify();
				}
				await tx.contact.update({
					where: { id: first },
					data: { companyId: other },
				});
				await verify();
			}, pairing);
		});
	}

	it("orders rapid assignments, timestamp ties, swaps and clears and rolls all rows back", async () => {
		await isolated(async ({ tx, company, other, first, second }) => {
			const fixed = new Date("2026-12-01T00:00:00.000Z");
			const assign = (primaryContactId: string | null, updatedAt: Date) =>
				tx.company.update({
					where: { id: company },
					data: { primaryContactId, updatedAt },
				});
			await assign(first, fixed);
			await assign(first, new Date(fixed.getTime() + 1));
			await assign(second, fixed);
			await assign(null, new Date(fixed.getTime() + 2));
			await assign(null, fixed);
			await assign(first, new Date(fixed.getTime() + 1));
			await tx.company.update({
				where: { id: company },
				data: { primaryContactRevision: 200, name: "Unrelated edit" },
			});
			const rows = await deliveries(tx, company);
			expect(rows.map((row) => row.data.relationshipRevision)).toEqual([
				1, 2, 3, 4,
			]);
			expect(rows[0]?.data.revision).toBe(rows[1]?.data.revision);
			expect(new Set(rows.map((row) => row.id)).size).toBe(4);
			expect(
				(await tx.company.findUniqueOrThrow({ where: { id: company } }))
					.primaryContactRevision,
			).toBe(4);
			expect(JSON.stringify(rows)).not.toContain(first);
			expect(JSON.stringify(rows)).not.toContain(second);
			expect(JSON.stringify(rows)).not.toContain("Synthetic");
			expect(await deliveries(tx, other)).toHaveLength(0);
		});
	});

	for (const action of [
		"delete contact",
		"archive contact",
		"archive company",
		"reparent",
		"unlink",
		"delete company",
	] as const) {
		it(`emits one implicit clear on ${action}`, async () => {
			await isolated(async ({ tx, company, other, first, second }) => {
				await tx.company.update({
					where: { id: company },
					data: { primaryContactId: first },
				});
				await tx.contact.delete({ where: { id: second } });
				expect(await deliveries(tx, company)).toHaveLength(1);
				switch (action) {
					case "delete contact":
						await tx.contact.delete({ where: { id: first } });
						break;
					case "archive contact":
						await tx.contact.update({
							where: { id: first },
							data: { archivedAt: new Date() },
						});
						break;
					case "archive company":
						await tx.company.update({
							where: { id: company },
							data: { archivedAt: new Date() },
						});
						break;
					case "reparent":
						await tx.contact.update({
							where: { id: first },
							data: { companyId: other },
						});
						break;
					case "unlink":
						await tx.companyContact.deleteMany({
							where: { companyId: company, contactId: first },
						});
						break;
					case "delete company":
						await tx.company.delete({ where: { id: company } });
						break;
				}
				const rows = await deliveries(tx, company);
				expect(rows.map((row) => row.data.relationshipRevision)).toEqual([
					1, 2,
				]);
				if (action !== "delete company") {
					const row = await tx.company.findUniqueOrThrow({
						where: { id: company },
					});
					expect(row.primaryContactId).toBeNull();
					expect(row.primaryContactRevision).toBe(2);
					expect(rows[1]?.data.revision).toBe(row.updatedAt.toISOString());
				}
				if (action === "archive contact")
					await tx.contact.update({
						where: { id: first },
						data: { archivedAt: null },
					});
				if (action === "archive company")
					await tx.company.update({
						where: { id: company },
						data: { archivedAt: null },
					});
				if (action === "archive company" || action === "archive contact") {
					expect(
						await tx.company.findUniqueOrThrow({ where: { id: company } }),
					).toMatchObject({
						primaryContactId: null,
						primaryContactRevision: 2,
					});
					expect(await deliveries(tx, company)).toEqual(rows);
				}
				expect(await deliveries(tx, other)).toHaveLength(0);
			});
		});
	}

	it("keeps ordering when the pairing stops sending", async () => {
		await isolated(async ({ tx, company, first }) => {
			await tx.primaryWebhookBinding.update({
				where: { id: 1 },
				data: { enabled: false },
			});
			const assigned = await tx.company.update({
				where: { id: company },
				data: { primaryContactId: first },
			});
			expect(assigned.primaryContactRevision).toBe(1);
			expect(await deliveries(tx, company)).toHaveLength(0);
		});
	});
});
