import { expect, test } from "bun:test";
import { companyAppsSchema, spaceApps } from "../src/inferops-apps";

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
			`http://localhost:32700/mind?tab=pages&workspace=${space}#procedure`,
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
