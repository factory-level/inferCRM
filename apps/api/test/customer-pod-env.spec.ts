import { expect, test } from "bun:test";
import { validateEnv } from "../src/config/env.validation";

const required = {
	DATABASE_URL: "postgres://postgres:postgres@localhost/crm_test",
	BETTER_AUTH_SECRET: "environment-fixture-secret-32-characters",
	ALLOWED_SIGN_IN: "example.test",
};

test("blank optional pod values preserve native startup", () => {
	const result = validateEnv({
		...required,
		INFEROPS_AUTH_ORIGIN: "",
		INFEROPS_SPACE_ID: "",
		CRM_AUTH_COOKIE_PREFIX: "",
	});
	expect(result.INFEROPS_AUTH_ORIGIN).toBeUndefined();
	expect(result.INFEROPS_SPACE_ID).toBeUndefined();
	expect(result.CRM_AUTH_COOKIE_PREFIX).toBeUndefined();
});

test("a malformed configured issuer fails validation", () => {
	expect(() =>
		validateEnv({ ...required, INFEROPS_AUTH_ORIGIN: "not-an-origin" }),
	).toThrow("INFEROPS_AUTH_ORIGIN");
});
