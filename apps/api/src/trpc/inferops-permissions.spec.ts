import { describe, expect, test } from "bun:test";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { canUseInferopsProcedure } from "@crm/auth/inferops-procedures";

const decisions = (
	allow: (permission: string) => boolean,
): InferopsCrmDecisions =>
	Object.fromEntries(
		inferopsCrmPermissions.map((p) => [p, allow(p)]),
	) as InferopsCrmDecisions;
const all = decisions(() => true);
const reads = decisions((p) => p.endsWith(":read"));

describe("central CRM operation grants", () => {
	test.each(["owner", "admin", "member", "viewer"])(
		"%s can read permitted relationships",
		(role) => {
			for (const path of [
				"companies.list",
				"companies.primaryRelationship",
				"contacts.primaryRelationship",
				"contacts.byId",
				"deals.byId",
				"search.quick",
				"dashboard.summary",
				"workspace.identity",
				"companies.contacts",
				"contactGroups.list",
				"pipelines.list",
				"enrichment.queue",
			])
				expect(canUseInferopsProcedure(role, path, "query", reads)).toBe(true);
		},
	);
	test("nested records and counts require every disclosed relationship grant", () => {
		for (const denied of [
			"crm-company:read",
			"crm-contact:read",
			"crm-deal:read",
		])
			for (const path of [
				"companies.list",
				"companies.primaryRelationship",
				"contacts.primaryRelationship",
				"contacts.byId",
				"deals.byId",
				"search.quick",
				"dashboard.summary",
				"pipelines.list",
				"enrichment.queue",
			])
				expect(
					canUseInferopsProcedure(
						"owner",
						path,
						"query",
						decisions((p) => p !== denied),
					),
				).toBe(false);
	});
	test.each([
		["companies.create", "crm-company:create"],
		["contacts.update", "crm-contact:update"],
		["companies.restore", "crm-company:update"],
		["deals.bulkArchive", "crm-deal:archive"],
		["deals.attachContact", "crm-deal:update"],
		["contacts.bulkSetCompany", "crm-contact:update"],
		["companies.linkContact", "crm-company:update"],
		["companies.setContactGroup", "crm-company:update"],
		["companies.unlinkContact", "crm-company:update"],
		["contactGroups.create", "crm:manage"],
		["contactGroups.update", "crm:manage"],
		["contactGroups.remove", "crm:manage"],
	])("%s intersects the exact central write decision", (path, permission) => {
		expect(canUseInferopsProcedure("owner", path, "mutation", all)).toBe(true);
		expect(
			canUseInferopsProcedure(
				"admin",
				path,
				"mutation",
				decisions((p) => p !== permission),
			),
		).toBe(false);
		expect(canUseInferopsProcedure("member", path, "mutation", reads)).toBe(
			false,
		);
		expect(canUseInferopsProcedure("viewer", path, "mutation", all)).toBe(
			false,
		);
	});
	test.each([
		"apiKeys.list",
		"sso.settings",
		"workspace.setMemberRole",
		"agents.runNow",
		"companies.enrich",
		"activities.create",
		"conversations.answerBuilderApproval",
		"companies.purge",
		"newFeature.read",
		"activities.timeline",
		"activities.timelineCounts",
		"activities.tasks",
		"google.thread",
		"google.event",
		"tracking.companyActivity",
		"tracking.contactActivity",
		"agents.list",
		"conversations.list",
		"conversations.builderList",
		"conversations.events",
		"contacts.enrich",
	])("unmapped %s stays unavailable even to an owner", (path) => {
		for (const type of ["query", "mutation"])
			expect(canUseInferopsProcedure("owner", path, type, all)).toBe(false);
	});
	test("unknown roles, operation types and absent decisions fail closed", () => {
		expect(
			canUseInferopsProcedure("unknown", "companies.list", "query", all),
		).toBe(false);
		expect(
			canUseInferopsProcedure("owner", "companies.list", "subscription", all),
		).toBe(false);
		expect(
			canUseInferopsProcedure(
				"owner",
				"companies.list",
				"query",
				{} as InferopsCrmDecisions,
			),
		).toBe(false);
	});
});

test("implicit company creation cannot bypass a contact-only create grant", () => {
	expect(
		canUseInferopsProcedure(
			"owner",
			"contacts.create",
			"mutation",
			decisions((p) => p !== "crm-company:create"),
		),
	).toBe(false);
	expect(
		canUseInferopsProcedure("owner", "contacts.create", "mutation", all),
	).toBe(true);
});

test("instance management and owner selectors require their declared central grants", () => {
	for (const path of [
		"workspace.update",
		"mcp.start",
		"settings.setResearchKey",
	]) {
		expect(canUseInferopsProcedure("owner", path, "mutation", all)).toBe(true);
		expect(
			canUseInferopsProcedure(
				"admin",
				path,
				"mutation",
				decisions((p) => p !== "crm:manage"),
			),
		).toBe(false);
	}
	expect(canUseInferopsProcedure("viewer", "users.list", "query", reads)).toBe(
		true,
	);
	expect(
		canUseInferopsProcedure(
			"owner",
			"users.list",
			"query",
			decisions((p) => p !== "member:read"),
		),
	).toBe(false);
});

describe("external links", () => {
	test.each(["owner", "admin", "member", "viewer"])(
		"%s can list and ask InferOps to remove a link",
		(role) => {
			expect(
				canUseInferopsProcedure(role, "externalLinks.list", "query", reads),
			).toBe(true);
			expect(
				canUseInferopsProcedure(
					role,
					"externalLinks.remove",
					"mutation",
					reads,
				),
			).toBe(true);
		},
	);
	test("removal still needs every relationship read", () => {
		expect(
			canUseInferopsProcedure(
				"owner",
				"externalLinks.remove",
				"mutation",
				decisions((p) => p !== "crm-deal:read"),
			),
		).toBe(false);
	});
	test.each(["externalLinks.create", "externalLinks.removeReference"])(
		"%s stays with the InferOps service account",
		(path) => {
			expect(canUseInferopsProcedure("owner", path, "mutation", all)).toBe(
				false,
			);
		},
	);
});
