import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

assert(
	process.env.TEST_DATABASE_URL &&
		new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test"),
);
const base = "http://localhost:33123";
const issuer = "http://localhost:33124";
Object.assign(process.env, {
	NODE_ENV: "test",
	BETTER_AUTH_SECRET: "isolated-oauth-test-secret-32-characters",
	INFEROPS_AUTH_ORIGIN: issuer,
	INFERLAB_TENANT_ID: "oauth-test-tenant",
	INFEROPS_SPACE_ID: "oauth-test-space",
	API_URL: base,
	APP_URL: base,
	ALLOWED_SIGN_IN: "example.test",
	GOOGLE_CLIENT_ID: "test-google",
	GOOGLE_CLIENT_SECRET: "test-google-secret",
	SLACK_CLIENT_ID: "test-slack",
	SLACK_CLIENT_SECRET: "test-slack-secret",
	CRM_TELEMETRY_DISABLED: "1",
	DO_NOT_TRACK: "1",
});
const centralUser = {
	id: randomUUID(),
	email: `${randomUUID()}@example.test`,
	name: "Central sign-in fixture",
	tenantId: "oauth-test-tenant",
	workspaces: [
		{ workspaceId: "oauth-test-space", role: "owner", deniedPermissions: [] },
	],
};
const centralGrant = {
	token: randomUUID(),
	refreshToken: randomUUID(),
	user: centralUser,
};
const grants = new Map([[`Bearer ${centralGrant.token}`, centralUser]]);
let providerUser;
let tokenRequests = 0;
let tokenRefreshes = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const request = new Request(input, init);
	if (request.url === `${issuer}/auth/token`) {
		const body = await request.json();
		assert.equal(body.clientId, "infercrm");
		assert.equal(body.redirectUri, `${base}/api/auth/oauth2/callback/inferops`);
		assert(body.codeVerifier);
		return Response.json(centralGrant);
	}
	if (request.url === `${issuer}/auth/session`) {
		const user = grants.get(request.headers.get("authorization"));
		return user ? Response.json({ user }) : new Response(null, { status: 401 });
	}
	if (new URL(request.url).pathname === "/auth/permissions") {
		const user = grants.get(request.headers.get("authorization"));
		if (!user) return new Response(null, { status: 401 });
		assert.equal(request.headers.get("x-space-id"), "oauth-test-space");
		const requested = new URL(request.url).searchParams
			.get("permissions")
			.split(",");
		const role = user.workspaces[0].role;
		return Response.json({
			workspaceId: "oauth-test-space",
			role,
			assumed: false,
			decisions: requested.map((permission) => ({
				permission,
				allowed: role === "owner" || permission.endsWith(":read"),
			})),
		});
	}
	if (request.url === `${issuer}/auth/refresh`)
		return new Response(null, { status: 401 });
	if (request.url === "https://oauth2.googleapis.com/token") {
		const form = new URLSearchParams(await request.text());
		if (form.get("grant_type") === "refresh_token") tokenRefreshes++;
		else tokenRequests++;
		assert(providerUser);
		const payload = Buffer.from(
			JSON.stringify({
				sub: `google-${providerUser.id}`,
				email: providerUser.email,
				email_verified: true,
				name: "OAuth fixture",
				hd: "example.test",
			}),
		).toString("base64url");
		return Response.json({
			access_token: "fixture-google-access",
			refresh_token: "fixture-google-refresh",
			expires_in: 3600,
			token_type: "Bearer",
			scope: "openid email profile",
			id_token: `eyJhbGciOiJub25lIn0.${payload}.`,
		});
	}
	throw new Error(
		`Unexpected provider request: ${new URL(request.url).origin}${new URL(request.url).pathname}`,
	);
};
const { db } = await import("@crm/db");
const { auth } = await import("../../src/auth.ts");
const { createSecretBox } = await import("../../src/secret-box.ts");
const { ensureWorkspaceMembership, WORKSPACE_ID } = await import(
	"../../src/organization.ts"
);
const { createAuthMiddleware } = await import("better-auth/api");
const { applySetCookies } = await import("better-auth/cookies");
const context = await auth.$context;
const box = createSecretBox(
	createHash("sha256").update(process.env.BETTER_AUTH_SECRET).digest("base64"),
);
assert(box);
const ownedUsers = [];
const hadWorkspace = Boolean(
	await db.organization.findUnique({ where: { id: WORKSPACE_ID } }),
);
function mergeCookies(jar, response) {
	for (const value of response.headers.getSetCookie()) {
		const pair = value.split(";", 1)[0];
		const at = pair.indexOf("=");
		jar.set(pair.slice(0, at), pair.slice(at + 1));
	}
}
async function call(path, jar, body) {
	const headers = new Headers({
		origin: base,
		cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
	});
	if (body) headers.set("content-type", "application/json");
	const response = await auth.handler(
		new Request(`${base}/api/auth${path}`, {
			method: body ? "POST" : "GET",
			headers,
			body: body ? JSON.stringify(body) : undefined,
		}),
	);
	mergeCookies(jar, response);
	return response;
}
async function person() {
	const id = randomUUID();
	const email = `${id}@example.test`;
	const token = randomUUID();
	const sessionId = randomUUID();
	const user = {
		id: `central-${id}`,
		email,
		name: "OAuth test",
		tenantId: "oauth-test-tenant",
		workspaces: [
			{ workspaceId: "oauth-test-space", role: "owner", deniedPermissions: [] },
		],
	};
	ownedUsers.push(id);
	await db.user.create({ data: { id, name: "OAuth test", email } });
	await ensureWorkspaceMembership(id);
	await db.session.create({
		data: {
			id: sessionId,
			userId: id,
			token,
			expiresAt: new Date(Date.now() + 600_000),
		},
	});
	await db.inferopsSession.create({
		data: {
			sessionId,
			credentials: box.encrypt(
				JSON.stringify({ issuer, token, refreshToken: randomUUID(), user }),
				"inferops-session-v1",
			),
		},
	});
	grants.set(`Bearer ${token}`, user);
	const cookie = context.authCookies.sessionToken;
	const serialize = createAuthMiddleware(async (ctx) =>
		ctx.setSignedCookie(cookie.name, token, context.secret, cookie.attributes),
	);
	const headers = new Headers();
	applySetCookies(headers, [await serialize({ headers: new Headers() })]);
	const jar = new Map(
		(headers.get("cookie") ?? "")
			.split("; ")
			.filter(Boolean)
			.map((pair) => {
				const at = pair.indexOf("=");
				return [pair.slice(0, at), pair.slice(at + 1)];
			}),
	);
	return { id, email, token, jar, user };
}
async function startLink(user) {
	const response = await call("/link-social", user.jar, {
		provider: "google",
		callbackURL: `${base}/connected`,
		errorCallbackURL: `${base}/connection-error`,
	});
	assert.equal(response.status, 200);
	const url = new URL((await response.json()).url);
	assert.equal(url.origin, "https://accounts.google.com");
	assert(url.searchParams.get("state"));
	return url.searchParams.get("state");
}
async function callback(user, state) {
	providerUser = user;
	return call(
		`/callback/google?code=fixture-code&state=${encodeURIComponent(state)}`,
		user.jar,
	);
}
async function assertUnlinked(user) {
	assert.equal(
		await db.account.count({
			where: { userId: user.id, providerId: "google" },
		}),
		0,
	);
}
try {
	const centralJar = new Map();
	const login = await call("/sign-in/social", centralJar, {
		provider: "inferops",
		callbackURL: `${base}/`,
	});
	assert.equal(login.status, 200);
	const authorize = new URL((await login.json()).url);
	assert.equal(authorize.origin, issuer);
	const centralState = authorize.searchParams.get("state");
	assert(centralState);
	const legacy = await call(
		`/oauth2/callback/inferops?code=central-code&state=${encodeURIComponent(centralState)}`,
		centralJar,
	);
	assert.equal(legacy.status, 302);
	const target = new URL(legacy.headers.get("location"));
	assert.equal(target.pathname, "/api/auth/callback/inferops");
	const centralCallback = await call(
		`/callback/inferops${target.search}`,
		centralJar,
	);
	assert.equal(centralCallback.status, 302);
	const centralAccount = await db.account.findFirstOrThrow({
		where: { providerId: "inferops", accountId: `${issuer}|${centralUser.id}` },
	});
	ownedUsers.push(centralAccount.userId);
	const centralSession = await call("/get-session", centralJar);
	assert.equal((await centralSession.json()).user.id, centralAccount.userId);
	assert.equal(
		await db.inferopsSession.count({
			where: { session: { userId: centralAccount.userId } },
		}),
		1,
	);
	console.log("case: central sign-in survives Slack configuration");
	const a = await person();
	const b = await person();
	assert.equal(
		(await call("/sign-in/social", a.jar, { provider: "google" })).status,
		403,
	);
	assert.equal(
		(await call("/sign-in/social", a.jar, { provider: "slack" })).status,
		403,
	);
	console.log("case: alternative primary sign-in stays blocked");
	const switchState = await startLink(a);
	const originalSession = a.jar.get(context.authCookies.sessionToken.name);
	a.jar.set(
		context.authCookies.sessionToken.name,
		b.jar.get(context.authCookies.sessionToken.name),
	);
	const switched = await callback(a, switchState);
	assert(switched.status >= 300);
	await assertUnlinked(a);
	await assertUnlinked(b);
	a.jar.set(context.authCookies.sessionToken.name, originalSession);
	console.log(
		"case: switching users cannot complete another user's connection",
	);
	const revokedState = await startLink(a);
	grants.delete(`Bearer ${a.token}`);
	const beforeRevoked = tokenRequests;
	assert((await callback(a, revokedState)).status >= 400);
	assert.equal(tokenRequests, beforeRevoked);
	await assertUnlinked(a);
	grants.set(`Bearer ${a.token}`, a.user);
	console.log("case: revoked central access refuses provider exchange");
	const downgradedState = await startLink(a);
	a.user.workspaces[0].role = "member";
	const beforeDowngrade = tokenRequests;
	assert.equal((await callback(a, downgradedState)).status, 403);
	assert.equal(tokenRequests, beforeDowngrade);
	await assertUnlinked(a);
	a.user.workspaces[0].role = "owner";
	console.log("case: downgraded roles cannot finish connector setup");
	const validState = await startLink(a);
	const linked = await callback(a, validState);
	assert.equal(linked.status, 302);
	assert.equal(new URL(linked.headers.get("location")).pathname, "/connected");
	const account = await db.account.findFirstOrThrow({
		where: { userId: a.id, providerId: "google" },
	});
	assert.equal(account.accountId, `google-${a.id}`);
	console.log("case: admitted initiating user completes provider linking");
	await db.account.update({
		where: { id: account.id },
		data: { accessTokenExpiresAt: new Date(0) },
	});
	const refreshed = await auth.api.getAccessToken({
		body: { accountId: account.id, userId: a.id },
	});
	assert.equal(refreshed.accessToken, "fixture-google-access");
	assert.equal(tokenRefreshes, 1);
	assert(
		(await db.account.findUniqueOrThrow({ where: { id: account.id } }))
			.accessTokenExpiresAt > new Date(),
	);
	assert.equal(
		(
			await call("/get-access-token", a.jar, {
				accountId: account.id,
				userId: a.id,
			})
		).status,
		403,
	);
	console.log(
		"case: trusted mailbox refresh persists tokens while HTTP access stays blocked",
	);
} finally {
	globalThis.fetch = realFetch;
	await db.user.deleteMany({ where: { id: { in: ownedUsers } } });
	if (
		!hadWorkspace &&
		(await db.member.count({ where: { organizationId: WORKSPACE_ID } })) === 0
	)
		await db.organization.delete({ where: { id: WORKSPACE_ID } });
	await db.$disconnect();
}
