import { describe, expect, test } from "bun:test";
import { canUseInferopsProcedure } from "./inferops-permissions";

describe("central CRM operation grants", () => {
	test.each([
		"companies.create",
		"contacts.update",
		"deals.setStage",
		"activities.complete",
		"savedViews.update",
		"agents.runNow",
	])("members can perform %s", (path) => {
		expect(canUseInferopsProcedure("member", path, "mutation")).toBe(true);
		expect(canUseInferopsProcedure("viewer", path, "mutation")).toBe(false);
	});

	test.each([
		"companies.archive",
		"contacts.purge",
		"deals.bulkArchive",
		"deals.detachContact",
		"savedViews.delete",
		"workspace.update",
		"mcp.start",
		"settings.setResearchKey",
		"agents.deploy",
		"conversations.answerBuilderApproval",
		"newFeature.mutate",
	])("members cannot perform %s", (path) => {
		expect(canUseInferopsProcedure("member", path, "mutation")).toBe(false);
		expect(canUseInferopsProcedure("admin", path, "mutation")).toBe(true);
	});

	test.each([
		"apiKeys.list",
		"apiKeys.create",
		"sso.register",
		"workspace.setMemberRole",
	])("identity operation %s remains centrally managed", (path) => {
		for (const role of ["owner", "admin", "member", "viewer"])
			for (const type of ["query", "mutation"])
				expect(canUseInferopsProcedure(role, path, type)).toBe(false);
	});

	test("known roles can read; unknown roles and operation types fail closed", () => {
		for (const role of ["owner", "admin", "member", "viewer"])
			expect(canUseInferopsProcedure(role, "companies.list", "query")).toBe(
				true,
			);
		expect(canUseInferopsProcedure("unknown", "companies.list", "query")).toBe(
			false,
		);
		expect(canUseInferopsProcedure("owner", "companies.list", "unknown")).toBe(
			false,
		);
	});
});
