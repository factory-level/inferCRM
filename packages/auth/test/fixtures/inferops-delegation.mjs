import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";

const testUrl = process.env.TEST_DATABASE_URL;
assert(testUrl && new URL(testUrl).pathname.endsWith("_test"));
process.env.DATABASE_URL = testUrl;
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET = "isolated-delegation-test-secret-32-chars";
process.env.INFERLAB_TENANT_ID = "test-tenant";
process.env.INFEROPS_SPACE_ID = "test-space";
const pairing = "4f1c2b3a-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const secret = "whsec_delegation_fixture_0123456789abcdef";
process.env.INFEROPS_WEBHOOK_URL = `https://inferops.example.test/crm/ingress/${pairing}`;
process.env.INFEROPS_WEBHOOK_SECRET = secret;

let state;
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path !== "/auth/delegations/introspect")
			return new Response(null, { status: 404 });
		state.requests++;
		const raw = await request.text();
		const timestamp = request.headers.get("x-infercrm-timestamp");
		assert.equal(request.headers.get("x-infercrm-connection"), pairing);
		assert.equal(
			request.headers.get("x-infercrm-signature"),
			`v1=${createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex")}`,
		);
		assert(Math.abs(Date.now() / 1000 - Number(timestamp)) < 60);
		const body = JSON.parse(raw);
		state.asked = body.permissions;
		if (state.unavailable) return new Response(null, { status: 503 });
		if (body.token !== state.token || state.inactive)
			return Response.json({ active: false });
		const decisions = body.permissions
			.filter((p) => !(state.missingDecision && p === "crm-deal:archive"))
			.map((permission) => ({
				permission,
				allowed: permission.endsWith(":read"),
			}));
		return Response.json({
			active: true,
			sub: state.sub,
			tenantId: state.tenantId ?? "test-tenant",
			spaceId: state.spaceId ?? "test-space",
			connectionId: "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d",
			scopeVersion: 1,
			reads: ["POST /contacts/search", "GET /contacts/{id}"],
			writes: ["PATCH /contacts/{id}"],
			expiresAt: new Date(Date.now() + 300_000).toISOString(),
			role: state.role ?? "member",
			decisions,
		});
	},
});
process.env.INFEROPS_AUTH_ORIGIN = `http://127.0.0.1:${server.port}`;

const { db } = await import("@crm/db");
const {
	resolveInferopsDelegation,
	InferopsDelegationError,
	delegationAllowsRoute,
	inferopsDelegationsEnabled,
} = await import("../../src/inferops-delegation.ts");
const { inferopsCrmPermissions } = await import(
	"../../src/inferops-permissions.ts"
);
const { restRouteOfMeta } = await import("@crm/validation/inferops-delegation");

const issuer = process.env.INFEROPS_AUTH_ORIGIN;
const users = [];

async function person(sub) {
	const id = `delegation-${randomUUID()}`;
	users.push(id);
	await db.user.create({
		data: {
			id,
			email: `${id}@example.test`,
			name: "Delegated member",
			createdAt: new Date(),
			updatedAt: new Date(),
		},
	});
	await db.account.create({
		data: {
			id: `${id}-account`,
			userId: id,
			providerId: "inferops",
			accountId: `${issuer}|${sub}`,
			createdAt: new Date(),
			updatedAt: new Date(),
		},
	});
	return id;
}

async function refusedWith(status, run) {
	await assert.rejects(run, (error) => {
		assert(error instanceof InferopsDelegationError);
		assert.equal(error.status, status);
		return true;
	});
}

async function runCase(name, check) {
	state = { token: randomUUID(), sub: randomUUID(), requests: 0 };
	await check();
	console.log(`case: ${name}`);
}

try {
	assert.equal(inferopsDelegationsEnabled(), true);

	await runCase(
		"a live delegation resolves to the signed-in person, their role, decisions and routes",
		async () => {
			const userId = await person(state.sub);
			const d = await resolveInferopsDelegation(state.token);
			assert.equal(d.user.id, userId);
			assert.equal(d.role, "member");
			assert.deepEqual(state.asked, [...inferopsCrmPermissions]);
			assert.equal(d.permissions["crm-contact:read"], true);
			assert.equal(d.permissions["crm-contact:update"], false);
			assert.equal(
				delegationAllowsRoute(
					d,
					restRouteOfMeta({
						openapi: { method: "PATCH", path: "/contacts/{id}" },
					}),
				),
				true,
			);
			assert.equal(
				delegationAllowsRoute(
					d,
					restRouteOfMeta({
						openapi: { method: "DELETE", path: "/contacts/{id}" },
					}),
				),
				false,
			);
			assert.equal(delegationAllowsRoute(d, restRouteOfMeta(undefined)), false);
			assert.equal(state.requests, 1);
		},
	);

	await runCase("an inactive or unknown token is refused", async () => {
		await person(state.sub);
		await refusedWith("UNAUTHORIZED", () =>
			resolveInferopsDelegation("not-this-token"),
		);
		state.inactive = true;
		await refusedWith("UNAUTHORIZED", () =>
			resolveInferopsDelegation(state.token),
		);
	});

	await runCase(
		"another company or Space, or an unknown role, is refused",
		async () => {
			await person(state.sub);
			state.tenantId = "other-tenant";
			await refusedWith("UNAUTHORIZED", () =>
				resolveInferopsDelegation(state.token),
			);
			state.tenantId = undefined;
			state.spaceId = "other-space";
			await refusedWith("UNAUTHORIZED", () =>
				resolveInferopsDelegation(state.token),
			);
			state.spaceId = undefined;
			state.role = "superuser";
			await refusedWith("UNAUTHORIZED", () =>
				resolveInferopsDelegation(state.token),
			);
		},
	);

	await runCase(
		"a person who never signed in to this CRM is refused",
		async () => {
			await refusedWith("UNAUTHORIZED", () =>
				resolveInferopsDelegation(state.token),
			);
		},
	);

	await runCase(
		"an incomplete decision list or an outage is unavailable, never allowed",
		async () => {
			await person(state.sub);
			state.missingDecision = true;
			await refusedWith("SERVICE_UNAVAILABLE", () =>
				resolveInferopsDelegation(state.token),
			);
			state.missingDecision = false;
			state.unavailable = true;
			await refusedWith("SERVICE_UNAVAILABLE", () =>
				resolveInferopsDelegation(state.token),
			);
		},
	);
} finally {
	await db.account.deleteMany({ where: { userId: { in: users } } });
	await db.user.deleteMany({ where: { id: { in: users } } });
	await db.$disconnect();
	server.stop(true);
}
