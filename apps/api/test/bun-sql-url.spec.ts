import { describe, expect, it } from "bun:test";
import { bunSqlUrl, PRISMA_ONLY_PARAMS } from "./bun-sql-url";

describe("bunSqlUrl", () => {
	it("drops the Prisma schema parameter that Postgres rejects", () => {
		expect(
			bunSqlUrl(
				"postgresql://postgres:postgres@localhost:5432/crm_test?schema=public",
			),
		).toBe("postgresql://postgres:postgres@localhost:5432/crm_test");
	});

	it("keeps parameters Postgres understands", () => {
		expect(
			bunSqlUrl(
				"postgresql://user:p%40ss@db:5432/crm?schema=public&sslmode=require&application_name=crm",
			),
		).toBe(
			"postgresql://user:p%40ss@db:5432/crm?sslmode=require&application_name=crm",
		);
	});

	it("drops every Prisma-only parameter", () => {
		const query = PRISMA_ONLY_PARAMS.map((name) => `${name}=1`).join("&");
		expect(bunSqlUrl(`postgresql://localhost/crm?${query}`)).toBe(
			"postgresql://localhost/crm",
		);
	});

	it("leaves an unset URL empty", () => {
		expect(bunSqlUrl("")).toBe("");
	});

	it("leaves a URL without parameters unchanged", () => {
		expect(bunSqlUrl("postgresql://localhost:5432/crm")).toBe(
			"postgresql://localhost:5432/crm",
		);
	});
});
