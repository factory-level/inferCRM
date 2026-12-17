import assert from "node:assert/strict";
import { test } from "node:test";
import { suiteFixture } from "./suite";

const env = {
	NODE_ENV: "development",
	CRM_LOCAL_SUITE_SEED: "1",
	DATABASE_URL: "postgres://localhost/crm_297_fieldops",
	INFERLAB_TENANT_ID: "00000000-0000-4000-8000-000000000001",
	INFEROPS_SPACE_ID: "00000000-0000-4000-8000-00000000c100",
};
test("suite seed refuses foreign databases, Spaces and deployed execution", () => {
	assert.equal(suiteFixture(env).key, "electrical");
	for (const override of [
		{
			DATABASE_URL:
				"postgres://localhost/crm_297_fieldops?host=remote.example.test",
		},
		{ DATABASE_URL: "postgres://localhost/crm_297_fieldops?database=other" },
		{ DATABASE_URL: "postgres://localhost/crm_297_fieldops?port=5433" },
		{ DATABASE_URL: "postgres://localhost/crm_297_suite_drone" },
		{ DATABASE_URL: "postgres://remote.test/crm_297_fieldops" },
		{ DATABASE_URL: "postgres://localhost/crm_0" },
		{ NODE_ENV: "production" },
		{ K_SERVICE: "api" },
		{ VERCEL: "1" },
		{ INFERLAB_TENANT_ID: "foreign" },
		{ INFEROPS_SPACE_ID: "00000000-0000-4000-8000-00000000c200" },
		{ CRM_LOCAL_SUITE_SEED: "" },
	])
		assert.throws(() => suiteFixture({ ...env, ...override }));
});
