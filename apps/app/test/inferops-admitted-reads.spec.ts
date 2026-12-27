import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { canUseInferopsProcedure } from "@crm/auth/inferops-procedures";
import { hasWorkspaceSection } from "../lib/workspace-sections";
import { type QueryCalls, queriesReachedFrom } from "./trpc-queries";

const ENTRIES = [
	"app/(app)/[slug]/layout.tsx",
	"app/(app)/[slug]/deals/page.tsx",
	"components/crm/record-sheet/deal-sheet.tsx",
];
const OUTSIDE_THE_GRANT_MODEL = {
	"activities.tasks": "activities: notes, tasks and logged mail",
	"activities.timeline": "activities: notes, tasks and logged mail",
	"activities.timelineCounts": "activities: notes, tasks and logged mail",
	"google.event": "a person's synced calendar",
	"google.thread": "a person's synced mailbox",
	"tracking.companyActivity": "website visitor tracking",
	"tracking.contactActivity": "website visitor tracking",
	"agents.list": "agents",
	"conversations.builderList": "agents",
	"conversations.events": "agents",
	"conversations.list": "agents",
} satisfies Record<string, string>;

const reads = Object.fromEntries(
	inferopsCrmPermissions.map((p) => [p, p.endsWith(":read")]),
) as InferopsCrmDecisions;

const unaccounted = (calls: QueryCalls) =>
	[...calls.found]
		.filter(
			([path]) =>
				!canUseInferopsProcedure("viewer", path, "query", reads) &&
				!(path in OUTSIDE_THE_GRANT_MODEL),
		)
		.map(([path, file]) => `${path} (${file})`);

let reached: QueryCalls | undefined;
const pagesCalls = () => {
	reached ??= queriesReachedFrom(ENTRIES);
	return reached;
};

test("every query the nav, deals page and deal drawer make is admitted or named as outside", () => {
	const pages = pagesCalls();
	expect(pages.found.size).toBeGreaterThan(20);
	expect(pages.unresolved).toEqual([]);
	expect(unaccounted(pages)).toEqual([]);
	for (const path of ["pipelines.list", "enrichment.queue", "deals.byId"])
		expect(pages.found.has(path)).toBe(true);
}, 120_000);

test("the named exclusions are still refused and still asked for", () => {
	const pages = pagesCalls();
	for (const path of Object.keys(OUTSIDE_THE_GRANT_MODEL)) {
		expect(canUseInferopsProcedure("owner", path, "query", reads)).toBe(false);
		expect(pages.found.has(path)).toBe(true);
	}
}, 120_000);

test("an uncovered or untraceable query fails the check however the client is reached", () => {
	const fixture = queriesReachedFrom(["test/fixtures/uncovered-queries.tsx"]);
	expect(
		unaccounted(fixture)
			.map((entry) => entry.split(" ")[0])
			.toSorted(),
	).toEqual(["activities.myTasks", "tracking.settings", "tracking.sources"]);
	expect(fixture.found.has("users.me")).toBe(true);
	const lines = [
		...new Set(fixture.unresolved.map((entry) => Number(entry.split(":")[1]))),
	].toSorted((a, b) => a - b);
	expect(lines).toEqual([25, 26, 27, 28, 29, 31, 32, 33, 34, 36, 37]);
}, 120_000);

const REPO = join(import.meta.dir, "..", "..", "..");
const SKIPPED = new Set([
	"node_modules",
	"dist",
	".next",
	".turbo",
	"generated",
	"test",
	"__tests__",
]);
const TRPC_CLIENT =
	/from\s+["'](?:@trpc\/(?:client|tanstack-react-query|react-query)|[^"']*lib\/trpc\/client)["']|\buseTRPC\b/;

function sources(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory())
			return SKIPPED.has(entry.name) ? [] : sources(path);
		return /\.(?:ts|tsx|mts)$/.test(entry.name) &&
			!/\.(?:spec|test)\./.test(entry.name)
			? [path]
			: [];
	});
}

test("no package outside the web app calls tRPC, which the query scan does not cover", () => {
	const roots = ["apps", "packages"].flatMap((group) =>
		readdirSync(join(REPO, group), { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => join(REPO, group, entry.name)),
	);
	const outside = roots
		.filter((root) => relative(REPO, root) !== join("apps", "app"))
		.flatMap(sources)
		.filter((file) => TRPC_CLIENT.test(readFileSync(file, "utf8")))
		.map(
			(file) =>
				`${relative(REPO, file)} uses the tRPC client: extend test/trpc-queries.ts to scan it`,
		);
	expect(outside).toEqual([]);
});

test("local subscription conversations keep production exclusions and the central permission ceiling", () => {
	const owner = { ...reads, "crm:manage": true };
	expect(
		canUseInferopsProcedure(
			"owner",
			"conversations.createBuilder",
			"mutation",
			owner,
		),
	).toBe(false);
	expect(
		canUseInferopsProcedure(
			"owner",
			"conversations.createBuilder",
			"mutation",
			owner,
			true,
		),
	).toBe(true);
	expect(
		canUseInferopsProcedure(
			"viewer",
			"conversations.createBuilder",
			"mutation",
			owner,
			true,
		),
	).toBe(false);
	expect(
		canUseInferopsProcedure(
			"owner",
			"conversations.createBuilder",
			"mutation",
			reads,
			true,
		),
	).toBe(false);
	expect(
		canUseInferopsProcedure(
			"owner",
			"conversations.events",
			"query",
			{
				...owner,
				"crm-contact:read": false,
			},
			true,
		),
	).toBe(false);
	expect(
		canUseInferopsProcedure(
			"owner",
			"tracking.contactActivity",
			"query",
			owner,
			true,
		),
	).toBe(false);
});

test("integrated navigation follows the CRM grants even for owners", () => {
	const permissions = Object.fromEntries(
		inferopsCrmPermissions.map((permission) => [permission, true]),
	) as InferopsCrmDecisions;
	for (const [route, procedure] of [
		["/tasks", "activities.tasks"],
		["/settings/tracking", "tracking.settings"],
		["/settings/api-keys", "apiKeys.list"],
		["/settings/sso", "sso.settings"],
		["/companies/import", "companies.import"],
		["/", "dashboard.summary"],
		["/companies", "companies.list"],
		["/contacts", "contacts.list"],
		["/deals", "deals.list"],
		["/settings/members", "workspace.members"],
		["/settings/currencies", "currency.settings"],
	] as const) {
		const kind = procedure === "companies.import" ? "mutation" : "query";
		expect(hasWorkspaceSection(false, route)).toBe(true);
		expect(hasWorkspaceSection(true, route)).toBe(
			canUseInferopsProcedure("owner", procedure, kind, permissions),
		);
	}
});
