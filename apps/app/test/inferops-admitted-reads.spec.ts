import { expect, test } from "bun:test";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { canUseInferopsProcedure } from "@crm/auth/inferops-procedures";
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
	expect(fixture.unresolved).toEqual([
		"test/fixtures/uncovered-queries.tsx:27",
		"test/fixtures/uncovered-queries.tsx:38",
		"test/fixtures/uncovered-queries.tsx:39",
		"test/fixtures/uncovered-queries.tsx:48",
	]);
}, 120_000);
