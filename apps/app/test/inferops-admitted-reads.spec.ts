import { expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { canUseInferopsProcedure } from "@crm/auth/inferops-procedures";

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

const ROOT = join(import.meta.dir, "..");
const resolve = (spec: string, from: string) => {
	const base = spec.startsWith("@/")
		? join(ROOT, spec.slice(2))
		: spec.startsWith(".")
			? normalize(join(dirname(from), spec))
			: null;
	if (!base) return null;
	for (const ext of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"])
		if (statSync(base + ext, { throwIfNoEntry: false })?.isFile())
			return base + ext;
	return null;
};
const queriesReachedFrom = (entries: string[]) => {
	const seen = new Set<string>();
	const found = new Map<string, string>();
	const stack = entries.map((e) => join(ROOT, e));
	while (stack.length) {
		const file = stack.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const text = readFileSync(file, "utf8");
		for (const m of text.matchAll(
			/trpc\.([a-zA-Z]+)\.([a-zA-Z]+)\.(?:queryOptions|infiniteQueryOptions)\(/g,
		))
			found.set(`${m[1]}.${m[2]}`, relative(ROOT, file));
		for (const m of text.matchAll(
			/(?:import|export)[^;]*?from\s+"([^"]+)"|import\("([^"]+)"\)/g,
		)) {
			const next = resolve((m[1] ?? m[2]) as string, file);
			if (next) stack.push(next);
		}
	}
	return found;
};

const reads = Object.fromEntries(
	inferopsCrmPermissions.map((p) => [p, p.endsWith(":read")]),
) as InferopsCrmDecisions;

test("every query the nav, deals page and deal drawer make is admitted or named as outside", () => {
	const found = queriesReachedFrom(ENTRIES);
	expect(found.size).toBeGreaterThan(20);
	const unaccounted = [...found]
		.filter(
			([path]) =>
				!canUseInferopsProcedure("viewer", path, "query", reads) &&
				!(path in OUTSIDE_THE_GRANT_MODEL),
		)
		.map(([path, file]) => `${path} (${file})`);
	expect(unaccounted).toEqual([]);
	for (const path of ["pipelines.list", "enrichment.queue", "deals.byId"])
		expect(found.has(path)).toBe(true);
});

test("the named exclusions are still refused and still asked for", () => {
	const found = queriesReachedFrom(ENTRIES);
	for (const path of Object.keys(OUTSIDE_THE_GRANT_MODEL)) {
		expect(canUseInferopsProcedure("owner", path, "query", reads)).toBe(false);
		expect(found.has(path)).toBe(true);
	}
});
