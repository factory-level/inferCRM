import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import pg from "pg";

const MIGRATIONS = join(dirname(import.meta.dirname), "prisma", "migrations");
const TARGET = "20261206130000_company_contacts";

function scratchUrl() {
	const base = process.env.TEST_DATABASE_URL;
	if (!base) {
		throw new Error(
			"TEST_DATABASE_URL is not set. The company contacts migration test needs a server to make a scratch database on.",
		);
	}
	const parsed = new URL(base);
	const current = parsed.pathname.replace(/^\//, "");
	const name = `${current.replace(/_test$/, "")}_company_contacts_test`;
	const admin = new URL(base);
	admin.pathname = "/postgres";
	admin.search = "";
	parsed.pathname = `/${name}`;
	parsed.search = "";
	return { url: parsed.toString(), admin: admin.toString(), name };
}

const scratch = scratchUrl();
let client: pg.Client;

async function adminQuery(sql: string) {
	const admin = new pg.Client({ connectionString: scratch.admin });
	await admin.connect();
	try {
		await admin.query(sql);
	} finally {
		await admin.end();
	}
}

function migrationSql(name: string): string {
	return readFileSync(join(MIGRATIONS, name, "migration.sql"), "utf8");
}

const before = readdirSync(MIGRATIONS, { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && entry.name < TARGET)
	.map((entry) => entry.name)
	.sort();

async function links() {
	const result = await client.query<{
		companyId: string;
		contactId: string;
		groupId: string | null;
		isPrimary: boolean;
	}>(
		`SELECT "companyId", "contactId", "groupId", "isPrimary" FROM "companyContact" ORDER BY "companyId", "contactId"`,
	);
	return result.rows;
}

beforeAll(async () => {
	await adminQuery(`DROP DATABASE IF EXISTS "${scratch.name}"`);
	await adminQuery(`CREATE DATABASE "${scratch.name}"`);
	client = new pg.Client({ connectionString: scratch.url });
	await client.connect();
	for (const name of before) await client.query(migrationSql(name));

	await client.query(`
		INSERT INTO "company" ("id", "name", "updatedAt") VALUES
			('co_a', 'Landlord A', now()),
			('co_b', 'Landlord B', now());
		INSERT INTO "contact" ("id", "firstName", "companyId", "updatedAt") VALUES
			('ct_1', 'Ada', 'co_a', now()),
			('ct_2', 'Bea', 'co_a', now()),
			('ct_3', 'Cy', 'co_b', now()),
			('ct_4', 'Dee', NULL, now());
		UPDATE "company" SET "primaryContactId" = 'ct_2' WHERE "id" = 'co_a';
	`);

	await client.query(migrationSql(TARGET));
});

afterAll(async () => {
	await client?.end();
	await adminQuery(`DROP DATABASE IF EXISTS "${scratch.name}"`);
});

describe("the company contacts migration on existing rows", () => {
	test("every contact with a company gets a link, and the primary contact is marked", async () => {
		expect(await links()).toEqual([
			{ companyId: "co_a", contactId: "ct_1", groupId: null, isPrimary: false },
			{ companyId: "co_a", contactId: "ct_2", groupId: null, isPrimary: true },
			{ companyId: "co_b", contactId: "ct_3", groupId: null, isPrimary: false },
		]);
	});

	test("the contact's company and the company's primary contact are unchanged", async () => {
		const contacts = await client.query(
			`SELECT "id", "companyId" FROM "contact" ORDER BY "id"`,
		);
		expect(contacts.rows).toEqual([
			{ id: "ct_1", companyId: "co_a" },
			{ id: "ct_2", companyId: "co_a" },
			{ id: "ct_3", companyId: "co_b" },
			{ id: "ct_4", companyId: null },
		]);
		const company = await client.query(
			`SELECT "primaryContactId" FROM "company" WHERE "id" = 'co_a'`,
		);
		expect(company.rows[0]?.primaryContactId).toBe("ct_2");
	});
});

describe("after the migration, the links follow every writer", () => {
	test("a new contact with a company is linked to it", async () => {
		await client.query(
			`INSERT INTO "contact" ("id", "firstName", "companyId", "updatedAt") VALUES ('ct_5', 'Eve', 'co_b', now())`,
		);
		const rows = await links();
		expect(rows).toContainEqual({
			companyId: "co_b",
			contactId: "ct_5",
			groupId: null,
			isPrimary: false,
		});
	});

	test("a contact who moves company leaves an ungrouped link and keeps a grouped one", async () => {
		await client.query(`
			INSERT INTO "contactGroup" ("id", "name", "updatedAt") VALUES ('grp_pm', 'Property manager', now());
			UPDATE "companyContact" SET "groupId" = 'grp_pm' WHERE "companyId" = 'co_a' AND "contactId" = 'ct_1';
			UPDATE "contact" SET "companyId" = 'co_b' WHERE "id" IN ('ct_1', 'ct_3');
		`);
		const rows = await links();
		expect(rows).toContainEqual({
			companyId: "co_a",
			contactId: "ct_1",
			groupId: "grp_pm",
			isPrimary: false,
		});
		expect(rows).toContainEqual({
			companyId: "co_b",
			contactId: "ct_1",
			groupId: null,
			isPrimary: false,
		});
		expect(rows.filter((r) => r.contactId === "ct_3")).toEqual([
			{ companyId: "co_b", contactId: "ct_3", groupId: null, isPrimary: false },
		]);
	});

	test("a new primary contact moves the mark; one primary per company", async () => {
		await client.query(
			`UPDATE "company" SET "primaryContactId" = 'ct_1' WHERE "id" = 'co_a'`,
		);
		const primaries = (await links()).filter(
			(r) => r.companyId === "co_a" && r.isPrimary,
		);
		expect(primaries.map((r) => r.contactId)).toEqual(["ct_1"]);
		await client.query(
			`UPDATE "company" SET "primaryContactId" = NULL WHERE "id" = 'co_a'`,
		);
		expect(
			(await links()).filter((r) => r.companyId === "co_a" && r.isPrimary),
		).toEqual([]);
	});

	test("deleting a group ungroups its links; deleting a contact removes its links", async () => {
		await client.query(`DELETE FROM "contactGroup" WHERE "id" = 'grp_pm'`);
		expect(
			(await links()).find(
				(r) => r.companyId === "co_a" && r.contactId === "ct_1",
			)?.groupId,
		).toBeNull();
		await client.query(`DELETE FROM "contact" WHERE "id" = 'ct_5'`);
		expect((await links()).some((r) => r.contactId === "ct_5")).toBe(false);
	});
});
