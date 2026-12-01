import { expect, test } from "bun:test";
import { requestPath } from "./request-path";

test("OAuth callbacks never log codes or state", () => {
	expect(
		requestPath("/api/auth/oauth2/callback/inferops?code=secret&state=private"),
	).toBe("/api/auth/oauth2/callback/inferops");
	expect(requestPath("/api/mcp/callback?code=secret&state=private")).toBe(
		"/api/mcp/callback",
	);
	expect(requestPath("/rest/companies?page=2")).toBe("/rest/companies?page=2");
});
