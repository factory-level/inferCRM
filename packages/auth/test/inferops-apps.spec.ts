import { expect, test } from "bun:test";
import {
	companyAppsSchema,
	crmSwitchPlan,
	spaceApps,
} from "../src/inferops-apps";

const apps = companyAppsSchema.parse({
	tenantId: "company",
	name: "Company",
	spaces: [
		{ spaceId: "electrical", spaceName: "Electrical" },
		{ spaceId: "drone", spaceName: "Drone" },
	],
	activeSpaceId: "drone",
	activeSpaceVersion: "7",
	pod: {
		inferlab: "http://localhost:32700/mind?tab=pages#procedure",
		inferos: "http://localhost:38487",
		work: "http://localhost:32704",
		workBySpace: {
			electrical: "http://localhost:32730",
			drone: "http://localhost:32731",
		},
	},
});
test("Apps links carry no Space hint, so following one never selects a Space", () => {
	for (const own of ["electrical", "drone"]) {
		const result = spaceApps(apps, own);
		expect(result.pod?.inferlab).toBe(
			"http://localhost:32700/mind?tab=pages#procedure",
		);
		expect(result.pod?.inferos).toBe("http://localhost:38487");
		for (const href of [
			result.pod?.inferlab,
			result.pod?.inferos,
			result.pod?.work,
		])
			expect(new URL(href ?? "http://x").searchParams.has("space")).toBe(false);
	}
});
test("Work opens the active Space's own Work, whichever Space this CRM serves", () => {
	expect(spaceApps(apps, "electrical").pod?.work).toBe(
		"http://localhost:32731",
	);
	expect(
		spaceApps({ ...apps, activeSpaceId: "electrical" }, "drone").pod?.work,
	).toBe("http://localhost:32730");
	expect(spaceApps(apps, "drone").version).toBe("7");
});
test("no Work link unless it is known to serve the active Space", () => {
	if (!apps.pod) throw new Error("Expected fixture pod");
	expect(
		spaceApps({ ...apps, activeSpaceId: null }, "drone").pod?.work,
	).toBeUndefined();
	expect(
		spaceApps({ ...apps, pod: { ...apps.pod, workBySpace: {} } }, "drone").pod
			?.work,
	).toBeUndefined();
	expect(
		spaceApps(
			{ ...apps, pod: { ...apps.pod, workBySpace: undefined } },
			"drone",
		).pod?.work,
	).toBeUndefined();
	expect(spaceApps({ ...apps, pod: null }, "drone").pod).toBeNull();
});

const spaced = companyAppsSchema.parse({
	tenantId: "company",
	name: "Company",
	spaces: [
		{ spaceId: "drone", spaceName: "Drone" },
		{ spaceId: "events", spaceName: "Events" },
		{ spaceId: "electronics", spaceName: "Electronics" },
	],
	activeSpaceId: "events",
	pod: {
		inferlab: "http://localhost:32700",
		inferos: "http://localhost:38487",
		crmBySpace: {
			drone: "http://localhost:32750",
			events: "http://localhost:32751",
		},
	},
});
test("CRM shows its own Space and the active Space from InferOps", () => {
	const result = spaceApps(spaced, "drone");
	expect(result.activePlan).toEqual({
		kind: "crm",
		url: "http://localhost:32751",
	});
	expect(result.own).toEqual({ id: "drone", name: "Drone" });
	expect(result.active).toEqual({ id: "events", name: "Events" });
	expect(result.spaces.map((space) => space.id)).toEqual([
		"drone",
		"events",
		"electronics",
	]);
});
test("an active Space without a live grant is not shown", () => {
	const result = spaceApps({ ...spaced, activeSpaceId: "revoked" }, "drone");
	expect(result.active).toBeNull();
	expect(
		spaceApps({ ...spaced, activeSpaceId: null }, "drone").active,
	).toBeNull();
});
test("a person with both grants never gets another Space from this CRM", () => {
	expect(crmSwitchPlan(spaced, "drone", "drone")).toEqual({ kind: "here" });
	expect(crmSwitchPlan(spaced, "events", "drone")).toEqual({
		kind: "crm",
		url: "http://localhost:32751",
	});
});
test("a Space with no CRM stays here and says so", () => {
	expect(crmSwitchPlan(spaced, "electronics", "drone")).toEqual({
		kind: "unavailable",
		spaceName: "Electronics",
		inferlab: "http://localhost:32700",
	});
});
test("a CRM address for a Space the person has no grant to is never used", () => {
	const plan = crmSwitchPlan(
		{ ...spaced, spaces: spaced.spaces.filter((s) => s.spaceId !== "events") },
		"events",
		"drone",
	);
	expect(plan).toEqual({
		kind: "unavailable",
		spaceName: "That Space",
		inferlab: null,
	});
});
