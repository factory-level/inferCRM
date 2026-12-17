import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET = "isolated-instance-test-secret-32-characters";
process.env.INFEROPS_AUTH_ORIGIN = "http://localhost:1";
process.env.INFERLAB_TENANT_ID = "test-tenant";
process.env.INFEROPS_SPACE_ID = "drone";
process.env.TEST_DATABASE_URL =
	"postgres://unused:unused@localhost:1/unused_test";

const { checkInferopsUser } = await import("../../src/inferops.ts");
const person = (workspaces) => ({
	id: "central-subject",
	tenantId: "test-tenant",
	email: "both@example.test",
	name: "Both grants",
	workspaces,
});

const both = checkInferopsUser(
	person([
		{ workspaceId: "events", role: "owner", deniedPermissions: [] },
		{ workspaceId: "drone", role: "viewer", deniedPermissions: [] },
	]),
);
assert.equal(both.role, "viewer");
console.log("both grants: this CRM's own Space and role only");

assert.throws(
	() =>
		checkInferopsUser(
			person([{ workspaceId: "events", role: "owner", deniedPermissions: [] }]),
		),
	/does not have access to this CRM deployment/,
);
console.log("another Space's grant: refused");
