import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

const testUrl = process.env.TEST_DATABASE_URL;
assert(testUrl && new URL(testUrl).pathname.endsWith("_test"));
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET = "isolated-session-test-secret-32-characters";
process.env.INFERLAB_TENANT_ID = "test-tenant";
process.env.INFEROPS_SPACE_ID = "test-space";
let state;
let refreshStarted;
let releaseRefresh;
const centralUser = () => ({
	id: state.wrongSubject ? "other-subject" : "central-subject",
	tenantId: "test-tenant",
	email: "central@example.test",
	name: "Test member",
	workspaces: [
		{
			workspaceId: "test-space",
			role: "member",
			deniedPermissions: state.denied
				? ["crm-company:read"]
				: ["knowledge:publish", "location:review"],
		},
	],
});
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		state.requests++;
		const path = new URL(request.url).pathname;
		if (path === "/auth/session") {
			if (state.unavailable) return new Response(null, { status: 503 });
			if (
				!state.active ||
				request.headers.get("authorization") !== `Bearer ${state.token}`
			)
				return new Response(null, { status: 401 });
			return Response.json({ user: centralUser() });
		}
		if (path === "/auth/permissions") {
			assert.equal(request.headers.get("x-space-id"), "test-space");
			assert.equal(
				request.headers.get("authorization"),
				`Bearer ${state.token}`,
			);
			if (state.permissionOutage) return new Response(null, { status: 503 });
			const requested = new URL(request.url).searchParams
				.get("permissions")
				.split(",");
			return Response.json({
				workspaceId: state.wrongPermissionSpace ? "other-space" : "test-space",
				role: "member",
				assumed: false,
				decisions: requested.map((permission) => ({
					permission,
					allowed:
						permission.endsWith(":read") &&
						!(state.denied && permission === "crm-company:read"),
				})),
			});
		}
		if (path === "/project/references/ref-1/remove") {
			assert.equal(request.headers.get("x-space-id"), "test-space");
			if (request.headers.get("authorization") !== `Bearer ${state.token}`)
				return new Response(null, { status: 401 });
			return Response.json({ removed: true, backLink: "removed" });
		}
		const body = await request.json();
		if (path === "/auth/refresh") {
			state.refreshes++;
			if (
				state.rejectRefresh ||
				!state.active ||
				body.refreshToken !== state.refreshToken
			)
				return new Response(null, { status: 401 });
			if (refreshStarted) {
				refreshStarted();
				await new Promise((resolve) => {
					releaseRefresh = resolve;
				});
			}
			state.token = randomUUID();
			state.refreshToken = randomUUID();
			return Response.json({
				token: state.token,
				refreshToken: state.refreshToken,
				user: centralUser(),
			});
		}
		if (path === "/auth/sign-out") {
			if (state.rejectLogout) return new Response(null, { status: 503 });
			if (body.refreshToken !== state.refreshToken)
				return new Response(null, { status: 401 });
			state.active = false;
			return Response.json({ ok: true });
		}
		return new Response(null, { status: 404 });
	},
});
process.env.INFEROPS_AUTH_ORIGIN = `http://127.0.0.1:${server.port}`;
const { db } = await import("@crm/db");
const { createSecretBox } = await import("../../src/secret-box.ts");
const { validateInferopsSession, revokeInferopsSession, inferopsRequestAs } =
	await import("../../src/inferops.ts");
const box = createSecretBox(
	createHash("sha256").update(process.env.BETTER_AUTH_SECRET).digest("base64"),
);
assert(box);
const ownedUsers = [];
const purpose = "inferops-session-v1";
async function runCase(name, check) {
	state = {
		token: randomUUID(),
		refreshToken: randomUUID(),
		refreshes: 0,
		requests: 0,
		active: true,
	};
	refreshStarted = undefined;
	releaseRefresh = undefined;
	const userId = randomUUID();
	const sessionId = randomUUID();
	ownedUsers.push(userId);
	await db.user.create({
		data: { id: userId, name: "Session test", email: `${userId}@example.test` },
	});
	await db.session.create({
		data: {
			id: sessionId,
			userId,
			token: randomUUID(),
			expiresAt: new Date(Date.now() + 60_000),
		},
	});
	const credentials = box.encrypt(
		JSON.stringify({
			issuer: process.env.INFEROPS_AUTH_ORIGIN,
			token: "expired",
			refreshToken: state.refreshToken,
			user: centralUser(),
		}),
		purpose,
	);
	await db.inferopsSession.create({ data: { sessionId, credentials } });
	await check({ userId, sessionId, credentials });
	console.log(name);
}
try {
	for (const failure of ["permissionOutage", "wrongPermissionSpace"]) {
		await runCase(
			`permission ${failure} refuses and preserves rotated credentials`,
			async ({ userId, sessionId }) => {
				state[failure] = true;
				await assert.rejects(() => validateInferopsSession(sessionId, userId));
				const row = await db.inferopsSession.findUniqueOrThrow({
					where: { sessionId },
				});
				assert.equal(
					JSON.parse(box.decrypt(row.credentials, purpose)).refreshToken,
					state.refreshToken,
				);
				state[failure] = false;
				assert(
					(await validateInferopsSession(sessionId, userId)).permissions[
						"crm-company:read"
					],
				);
				assert.equal(state.refreshes, 1);
			},
		);
	}
	await runCase(
		"concurrent refresh consumes one rotating token",
		async ({ userId, sessionId }) => {
			const results = await Promise.all(
				Array.from({ length: 8 }, () =>
					validateInferopsSession(sessionId, userId),
				),
			);
			assert(
				results.every(
					(result) =>
						!result.canWrite &&
						!result.canManage &&
						result.permissions["crm-company:read"],
				),
			);
			assert.equal(state.refreshes, 1);
		},
	);
	await runCase(
		"denied decisions preserve sign-in and commit the rotated credential",
		async ({ userId, sessionId }) => {
			state.denied = true;
			assert.equal(
				(await validateInferopsSession(sessionId, userId)).permissions[
					"crm-company:read"
				],
				false,
			);
			const row = await db.inferopsSession.findUniqueOrThrow({
				where: { sessionId },
			});
			assert.equal(
				JSON.parse(box.decrypt(row.credentials, purpose)).refreshToken,
				state.refreshToken,
			);
			assert.equal(
				(await validateInferopsSession(sessionId, userId)).permissions[
					"crm-company:read"
				],
				false,
			);
			assert.equal(state.refreshes, 1);
		},
	);
	await runCase(
		"rejected refresh retains the prior binding",
		async ({ userId, sessionId, credentials }) => {
			state.rejectRefresh = true;
			await assert.rejects(() => validateInferopsSession(sessionId, userId));
			assert.equal(
				(await db.inferopsSession.findUniqueOrThrow({ where: { sessionId } }))
					.credentials,
				credentials,
			);
		},
	);
	await runCase(
		"refresh cannot switch the central subject",
		async ({ userId, sessionId, credentials }) => {
			state.wrongSubject = true;
			await assert.rejects(() => validateInferopsSession(sessionId, userId));
			assert.equal(
				(await db.inferopsSession.findUniqueOrThrow({ where: { sessionId } }))
					.credentials,
				credentials,
			);
		},
	);
	await runCase(
		"a different native user cannot use the session",
		async ({ sessionId }) => {
			await assert.rejects(() =>
				validateInferopsSession(sessionId, "other-native-user"),
			);
			assert.equal(state.requests, 0);
		},
	);
	await runCase(
		"authority outage refuses native access",
		async ({ userId, sessionId }) => {
			state.unavailable = true;
			await assert.rejects(() => validateInferopsSession(sessionId, userId));
			assert.equal(state.refreshes, 0);
		},
	);
	await runCase(
		"person requests carry the current grant and the CRM Space",
		async ({ userId, sessionId }) => {
			const response = await inferopsRequestAs(
				sessionId,
				userId,
				"/project/references/ref-1/remove",
				{ method: "POST" },
			);
			assert.equal(response.status, 200);
			assert.equal((await response.json()).removed, true);
			assert.equal(state.refreshes, 1);
			await assert.rejects(() =>
				inferopsRequestAs(
					sessionId,
					"other-native-user",
					"/project/references/ref-1/remove",
					{ method: "POST" },
				),
			);
		},
	);
	await runCase(
		"sign-out failures remain retryable",
		async ({ userId, sessionId }) => {
			state.rejectLogout = true;
			await assert.rejects(() => revokeInferopsSession(sessionId));
			assert.equal(state.active, true);
			state.rejectLogout = false;
			await revokeInferopsSession(sessionId);
			assert.equal(state.active, false);
			await assert.rejects(() => validateInferopsSession(sessionId, userId));
		},
	);
	await runCase(
		"sign-out waits for refresh and revokes the new token",
		async ({ userId, sessionId }) => {
			const started = new Promise((resolve) => {
				refreshStarted = resolve;
			});
			const refresh = validateInferopsSession(sessionId, userId);
			await started;
			const logout = revokeInferopsSession(sessionId);
			assert(releaseRefresh);
			releaseRefresh();
			await Promise.all([refresh, logout]);
			assert.equal(state.refreshes, 1);
			assert.equal(state.active, false);
		},
	);
} finally {
	await db.user.deleteMany({ where: { id: { in: ownedUsers } } });
	await db.$disconnect();
	server.stop(true);
}
