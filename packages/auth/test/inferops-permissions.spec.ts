import { expect, test } from "bun:test";
import {
	inferopsCrmDecisionsSchema,
	inferopsCrmPermissions,
} from "../src/inferops-permissions";

const response = () => ({
	workspaceId: "test-space",
	role: "member",
	assumed: false,
	decisions: inferopsCrmPermissions.map((permission) => ({
		permission,
		allowed: permission.endsWith(":read"),
	})),
});
test("central permission decisions preserve denials and bind Space, role and person authority", () => {
	const result = inferopsCrmDecisionsSchema("test-space", "member").parse(
		response(),
	);
	expect(result["crm-company:read"]).toBe(true);
	expect(result["crm-company:create"]).toBe(false);
	for (const value of [
		{ ...response(), workspaceId: "other-space" },
		{ ...response(), role: "owner" },
		{ ...response(), assumed: true },
		{ ...response(), decisions: response().decisions.slice(1) },
		{
			...response(),
			decisions: response().decisions.map(() => response().decisions[0]),
		},
		{
			...response(),
			decisions: [
				...response().decisions,
				{ permission: "unknown:manage", allowed: true },
			],
		},
		{
			...response(),
			decisions: response().decisions.map((d) => ({ ...d, allowed: "true" })),
		},
	])
		expect(() =>
			inferopsCrmDecisionsSchema("test-space", "member").parse(value),
		).toThrow();
});
