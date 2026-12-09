import { expect, test } from "bun:test";
import {
	companyAppsSchema,
	crmSwitchPlan,
	spaceApps,
} from "../src/inferops-apps";

const apps = companyAppsSchema.parse({
	tenantId: "company",
	name: "Company",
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
test("CRM returns to its exact Space and corresponding Work instance", () => {
	for (const [space, port] of [
		["electrical", 32730],
		["drone", 32731],
	] as const) {
		const result = spaceApps(apps, space);
		expect(result.pod?.inferlab).toBe(
			`http://localhost:32700/mind?tab=pages&space=${space}#procedure`,
		);
		expect(result.pod?.inferos).toBe(`http://localhost:38487/?space=${space}`);
		expect(result.pod?.work).toBe(`http://localhost:${port}`);
	}
});
test("missing Space destinations do not fall back to another Work instance", () => {
	if (!apps.pod) throw new Error("Expected fixture pod");
	expect(spaceApps(apps, "missing").pod?.work).toBeUndefined();
	expect(
		spaceApps({ ...apps, pod: { ...apps.pod, workBySpace: {} } }, "drone").pod
			?.work,
	).toBeUndefined();
	expect(spaceApps({ ...apps, pod: null }, "drone").pod).toBeNull();
});
test("legacy company Work remains available without a Space catalog", () => {
	if (!apps.pod) throw new Error("Expected fixture pod");
	expect(
		spaceApps(
			{ ...apps, pod: { ...apps.pod, workBySpace: undefined } },
			"drone",
		).pod?.work,
	).toBe("http://localhost:32704");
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
		inferlab: "http://localhost:32700/?space=electronics",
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
