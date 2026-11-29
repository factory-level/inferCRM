import { mock } from "bun:test";
import assert from "node:assert/strict";

const native = process.argv[2] === "native";
let oauthState = { link: { userId: "user-a" } };
let canManage = true;
const api = await import("better-auth/api");
mock.module("better-auth/api", () => ({
	...api,
	createAuthMiddleware: (handler) => handler,
	getSessionFromCtx: async () => ({
		session: { id: "session-a" },
		user: { id: "user-a" },
	}),
	getOAuthState: async () => oauthState,
}));
mock.module("@crm/db", () => ({
	db: {
		apikey: { findUnique: async () => null },
		$transaction: async () => ({ admission: { canManage, role: "owner" } }),
	},
}));
mock.module("../../src/env.ts", () => ({
	env: {
		inferops: native
			? undefined
			: {
					issuer: "http://localhost:12345",
					tenantId: "tenant-a",
					spaceId: "space-a",
					encryptionKey: "test-only-encryption-key-32-characters",
				},
	},
}));
const {
	inferopsBefore,
	requireInferopsConnectorTarget,
	requireInferopsExchange,
	withInferopsExchange,
} = await import("../../src/inferops.ts");
const callback = {
	request: new Request("http://localhost/callback"),
	path: "/oauth2/callback/:providerId",
	params: { providerId: "slack" },
};

await requireInferopsConnectorTarget();
if (native) {
	await withInferopsExchange(async () => {
		await requireInferopsConnectorTarget();
		requireInferopsExchange();
	});
} else {
	await withInferopsExchange(async () => {
		await assert.rejects(requireInferopsConnectorTarget);
		assert.throws(requireInferopsExchange);
		await inferopsBefore(callback);
		await requireInferopsConnectorTarget();
		oauthState = { link: { userId: "user-b" } };
		await assert.rejects(requireInferopsConnectorTarget);
		oauthState = null;
		await assert.rejects(requireInferopsConnectorTarget);
	});
	canManage = false;
	await withInferopsExchange(async () =>
		assert.rejects(() => inferopsBefore(callback)),
	);
	await withInferopsExchange(async () =>
		assert.rejects(() =>
			inferopsBefore({
				...callback,
				path: "/sign-in/oauth2",
				body: { providerId: "slack" },
			}),
		),
	);
}
console.log("connector boundaries verified");
