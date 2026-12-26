import { describe, expect, it } from "bun:test";
import {
	type InferopsDelegation,
	InferopsDelegationError,
} from "@crm/auth/inferops-delegation";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { primaryReadScope } from "@crm/validation/inferops-delegation";
import { ForbiddenException } from "@nestjs/common";
import type { TRPCError } from "@trpc/server";
import type { MiddlewareOptions } from "nestjs-trpc";
import { hasInferopsAuthority } from "../src/auth/inferops-authority";
import {
	primaryCompanyScope,
	primaryContactScope,
} from "../src/crm/primary-read";
import type {
	AuthedTrpcContext,
	BaseTrpcContext,
} from "../src/trpc/context.types";
import { AuthMiddleware } from "../src/trpc/middlewares/auth.middleware";
import type { RestIdempotency } from "../src/trpc/rest-idempotency";

const unusedIdempotency = {
	run: () => {
		throw new Error("No request here sends an idempotency key.");
	},
} as unknown as RestIdempotency;

const decisions = (allow: (p: string) => boolean): InferopsCrmDecisions =>
	Object.fromEntries(
		inferopsCrmPermissions.map((p) => [p, allow(p)]),
	) as InferopsCrmDecisions;

const person = {
	id: "delegated-person",
	name: "Delegated member",
	email: "delegated@example.test",
	emailVerified: false,
	image: null,
	createdAt: new Date(0),
	updatedAt: new Date(0),
};

const delegation = (
	overrides: Partial<InferopsDelegation> = {},
): InferopsDelegation => ({
	user: person,
	role: "member",
	permissions: decisions((p) => p.endsWith(":read")),
	routes: new Set([
		"POST /contacts/search",
		"GET /contacts/{id}",
		"PATCH /contacts/{id}",
	]),
	connectionId: "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d",
	scopeVersion: 1,
	...overrides,
});

const route = (method: string, path: string) => ({ openapi: { method, path } });

type Reached = {
	user?: AuthedTrpcContext["user"];
	authority: boolean;
} | null;

async function call(
	ctx: BaseTrpcContext,
	procedure: { path: string; type: "query" | "mutation"; meta: unknown },
) {
	let reached = null as Reached;
	const opts = {
		ctx,
		...procedure,
		input: undefined,
		getRawInput: async () => undefined,
		signal: undefined,
		next: (next?: { ctx?: AuthedTrpcContext }) => {
			reached = {
				user: next?.ctx?.user,
				authority: hasInferopsAuthority(),
			};
			return Promise.resolve({ ok: true, data: null, marker: "x" });
		},
	} as unknown as MiddlewareOptions;
	try {
		await new AuthMiddleware(unusedIdempotency).use(opts);
		return { reached, error: null as TRPCError | null };
	} catch (error) {
		return { reached, error: error as TRPCError };
	}
}

const byId = {
	path: "contacts.byId",
	type: "query" as const,
	meta: route("GET", "/contacts/{id}"),
};

describe("a request made with an InferOps delegation (ADR 0052 D3)", () => {
	it("runs as the delegated person, with InferOps authority, on a listed route it may use", async () => {
		const { reached, error } = await call(
			{ session: null, delegation: delegation() },
			byId,
		);
		expect(error).toBeNull();
		expect(reached).toEqual({ user: person, authority: true });
	});

	it("is refused on a route the delegation doesn't list, even one the person could use", async () => {
		const { reached, error } = await call(
			{ session: null, delegation: delegation() },
			{
				path: "contacts.purge",
				type: "mutation",
				meta: route("DELETE", "/contacts/{id}"),
			},
		);
		expect(error?.code).toBe("FORBIDDEN");
		expect(reached).toBeNull();
	});

	it("is refused on a listed write unless the person's role and InferOps permission allow it", async () => {
		const { reached, error } = await call(
			{ session: null, delegation: delegation() },
			{
				path: "contacts.update",
				type: "mutation",
				meta: route("PATCH", "/contacts/{id}"),
			},
		);
		expect(error?.code).toBe("FORBIDDEN");
		expect(reached).toBeNull();
		const allowed = await call(
			{
				session: null,
				delegation: delegation({
					role: "admin",
					permissions: decisions(
						(p) => p.endsWith(":read") || p === "crm-contact:update",
					),
				}),
			},
			{
				path: "contacts.update",
				type: "mutation",
				meta: route("PATCH", "/contacts/{id}"),
			},
		);
		expect(allowed.error).toBeNull();
	});

	it("is refused when the procedure carries no REST route", async () => {
		const { error } = await call(
			{ session: null, delegation: delegation() },
			{ path: "contacts.byId", type: "query", meta: undefined },
		);
		expect(error?.code).toBe("FORBIDDEN");
	});

	it("never falls back to a cookie session once a bearer was refused", async () => {
		for (const status of ["UNAUTHORIZED", "SERVICE_UNAVAILABLE"] as const) {
			const { reached, error } = await call(
				{
					session: {
						user: person,
						session: { id: "cookie-session" },
					} as BaseTrpcContext["session"],
					delegation: new InferopsDelegationError(status, "refused"),
				},
				byId,
			);
			expect(error?.code).toBe(status);
			expect(reached).toBeNull();
		}
	});
});

describe("delegated primary relationships", () => {
	const target = {
		crmConnectionId: delegation().connectionId,
		instanceId: "primary-instance",
		generation: 1,
		companyId: "company",
	};
	const company = {
		...target,
		resource: "company",
		contactRead: false,
	} as const;
	const contact = {
		...target,
		resource: "contact",
		contactId: "person",
		relationshipRevision: 2,
	} as const;
	const caller = { session: null, user: person };
	const companyCaller = {
		...caller,
		delegation: delegation({ primaryRead: company }),
	};
	const contactCaller = {
		...caller,
		delegation: delegation({ primaryRead: contact }),
	};

	it("requires an exact resource and identifier, even for an authenticated member", () => {
		expect(primaryCompanyScope(companyCaller, "company")).toEqual(company);
		expect(primaryContactScope(contactCaller, "person")).toEqual(contact);
		for (const ctx of [
			caller,
			{ ...caller, delegation: delegation() },
			contactCaller,
		]) {
			expect(() => primaryCompanyScope(ctx, "company")).toThrow(
				ForbiddenException,
			);
		}
		for (const ctx of [
			caller,
			{ ...caller, delegation: delegation() },
			companyCaller,
		]) {
			expect(() => primaryContactScope(ctx, "person")).toThrow(
				ForbiddenException,
			);
		}
		expect(() => primaryCompanyScope(companyCaller, "other")).toThrow(
			ForbiddenException,
		);
		expect(() => primaryContactScope(contactCaller, "other")).toThrow(
			ForbiddenException,
		);
	});

	it("rejects mixed, incomplete or invalid relationship grants", () => {
		expect(primaryReadScope.parse(company)).toEqual(company);
		expect(primaryReadScope.parse(contact)).toEqual(contact);
		for (const grant of [
			{ ...company, contactId: "person" },
			{ ...contact, contactRead: true },
			{ ...contact, relationshipRevision: undefined },
			{ ...contact, relationshipRevision: -1 },
			{ ...company, generation: 0 },
			{ ...company, companyId: "" },
		])
			expect(primaryReadScope.safeParse(grant).success).toBe(false);
	});
});
