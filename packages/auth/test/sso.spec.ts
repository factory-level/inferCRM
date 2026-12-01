import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { canConfigureSso, ssoProviderName } from "../src/sso";

const callbacks = () => {
	const module = join(import.meta.dir, "../src/sso.ts");
	const script = `const m = await import(${JSON.stringify(module)}); console.log(JSON.stringify({ base: m.ssoCallbackBase(), url: m.ssoCallbackURL("okta") }));`;
	const child = Bun.spawnSync([process.execPath, "-e", script], {
		env: {
			PATH: process.env.PATH ?? "",
			HOME: process.env.HOME ?? "",
			NODE_ENV: "test",
			TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
			API_URL: "https://crm.example.test",
		},
	});
	expect(child.exitCode).toBe(0);
	return z
		.object({ base: z.string(), url: z.string() })
		.parse(JSON.parse(child.stdout.toString().trim()));
};

describe("canConfigureSso", () => {
	it("is the same answer as renaming the workspace", () => {
		expect(canConfigureSso("owner")).toBe(true);
		expect(canConfigureSso("admin")).toBe(true);
		expect(canConfigureSso("member")).toBe(false);
		expect(canConfigureSso(null)).toBe(false);
	});
});

describe("ssoCallbackURL", () => {
	it("is the API origin plus the path better-auth mounts the callback on", () => {
		expect(callbacks().url).toBe(
			"https://crm.example.test/api/auth/sso/callback/okta",
		);
	});

	it("hangs off the base the settings page shows", () => {
		expect(callbacks().base).toBe(
			"https://crm.example.test/api/auth/sso/callback",
		);
	});
});

describe("ssoProviderName", () => {
	it("reads as a button on the sign-in page", () => {
		expect(ssoProviderName("okta")).toBe("Okta");
		expect(ssoProviderName("entra-id")).toBe("Entra Id");
		expect(ssoProviderName("jump_cloud")).toBe("Jump Cloud");
	});

	it("leaves an acronym alone", () => {
		expect(ssoProviderName("ADFS")).toBe("ADFS");
	});
});
