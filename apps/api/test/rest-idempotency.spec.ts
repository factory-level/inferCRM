import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { InferopsDelegation } from "@crm/auth/inferops-delegation";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { db } from "@crm/db";
import { TRPCError } from "@trpc/server";
import type { MiddlewareOptions } from "nestjs-trpc";
import type { BaseTrpcContext } from "../src/trpc/context.types";
import { AuthMiddleware } from "../src/trpc/middlewares/auth.middleware";
import {
	REST_IDEMPOTENCY_TTL_MS,
	RestIdempotency,
} from "../src/trpc/rest-idempotency";

const suffix = process.env.TEST_RUN_ID ?? "rest-idempotency-spec";
const userId = `idempotent-${suffix}`;
const other = `other-${suffix}`;
const idempotency = new RestIdempotency(db);
const middleware = new AuthMiddleware(idempotency);

const person = {
	id: userId,
	name: "Idempotent admin",
	email: `${userId}@example.test`,
	emailVerified: false,
	image: null,
	createdAt: new Date(0),
	updatedAt: new Date(0),
};

const delegation: InferopsDelegation = {
	user: person,
	role: "admin",
	permissions: Object.fromEntries(
		inferopsCrmPermissions.map((p) => [p, true]),
	) as InferopsCrmDecisions,
	routes: new Set(["PATCH /contacts/{id}", "GET /contacts/{id}"]),
	connectionId: "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d",
	scopeVersion: 1,
};

type Outcome = { ok: true; data: unknown } | { ok: false; error: unknown };

async function update(
	key: string | undefined,
	input: Record<string, string>,
	effect: () => Outcome | Promise<Outcome>,
	type: "mutation" | "query" = "mutation",
) {
	const ctx = {
		session: null,
		delegation,
		req: { headers: key === undefined ? {} : { "idempotency-key": key } },
	} as unknown as BaseTrpcContext;
	const opts = {
		ctx,
		path: type === "mutation" ? "contacts.update" : "contacts.byId",
		type,
		meta: {
			openapi: {
				method: type === "mutation" ? "PATCH" : "GET",
				path: "/contacts/{id}",
			},
		},
		input,
		getRawInput: async () => input,
		signal: undefined,
		next: async () => effect(),
	} as unknown as MiddlewareOptions;
	return middleware
		.use(opts)
		.catch((error: Error): Outcome => ({ ok: false, error }));
}

async function clean() {
	await db.restIdempotencyKey.deleteMany({
		where: { userId: { in: [userId, other] } },
	});
}

beforeAll(clean);
afterAll(clean);

describe("a delegated write with an idempotency key", () => {
	it("runs once, and a retry answers the first result without running again", async () => {
		let runs = 0;
		const effect = () => {
			runs++;
			return { ok: true as const, data: { id: "p1", revision: runs } };
		};
		const first = await update("action-1", { id: "p1", title: "CEO" }, effect);
		const retry = await update("action-1", { title: "CEO", id: "p1" }, effect);
		expect(first).toEqual({ ok: true, data: { id: "p1", revision: 1 } });
		expect(retry).toEqual({ ok: true, data: { id: "p1", revision: 1 } });
		expect(runs).toBe(1);
	});

	it("refuses the same key with another body, without running it", async () => {
		let runs = 0;
		const effect = () => {
			runs++;
			return { ok: true as const, data: null };
		};
		await update("action-2", { id: "p1", title: "CEO" }, effect);
		const reused = await update("action-2", { id: "p1", title: "CTO" }, effect);
		expect(reused.ok).toBe(false);
		expect((reused as { error: TRPCError }).error.code).toBe(
			"UNPROCESSABLE_CONTENT",
		);
		expect(runs).toBe(1);
	});

	it("answers that the outcome is unknown while a first attempt is unfinished", async () => {
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const first = update("action-3", { id: "p1" }, async () => {
			await held;
			return { ok: true as const, data: "done" };
		});
		await Bun.sleep(50);
		const second = await update("action-3", { id: "p1" }, () => ({
			ok: true,
			data: "again",
		}));
		expect(second.ok).toBe(false);
		expect((second as { error: TRPCError }).error.code).toBe("CONFLICT");
		release();
		expect(await first).toEqual({ ok: true, data: "done" });
	});

	it("leaves a first attempt that failed unexpectedly unknown, and replays a refusal", async () => {
		const crashed = await update("action-4", { id: "p1" }, () => ({
			ok: false,
			error: new TRPCError({ code: "INTERNAL_SERVER_ERROR" }),
		}));
		expect(crashed.ok).toBe(false);
		const retry = await update("action-4", { id: "p1" }, () => ({
			ok: true,
			data: "ran",
		}));
		expect((retry as { error: TRPCError }).error.code).toBe("CONFLICT");

		let runs = 0;
		const refused = () => {
			runs++;
			return {
				ok: false as const,
				error: new TRPCError({ code: "CONFLICT", message: "Stale revision." }),
			};
		};
		await update("action-5", { id: "p1" }, refused);
		const replay = await update("action-5", { id: "p1" }, refused);
		expect((replay as { error: TRPCError }).error.message).toBe(
			"Stale revision.",
		);
		expect(runs).toBe(1);
	});

	it("keeps each person's keys apart, and forgets a key after it expires", async () => {
		await db.restIdempotencyKey.create({
			data: {
				userId: other,
				key: "action-6",
				operation: "contacts.update",
				inputHash: "x",
				state: "DONE",
				outcome: { ok: true, data: "theirs" },
			},
		});
		const mine = await update("action-6", { id: "p1" }, () => ({
			ok: true,
			data: "mine",
		}));
		expect(mine).toEqual({ ok: true, data: "mine" });

		await db.restIdempotencyKey.update({
			where: { userId_key: { userId, key: "action-6" } },
			data: {
				createdAt: new Date(Date.now() - REST_IDEMPOTENCY_TTL_MS - 1000),
			},
		});
		const later = await update("action-6", { id: "p2" }, () => ({
			ok: true,
			data: "fresh",
		}));
		expect(later).toEqual({ ok: true, data: "fresh" });
	});

	it("leaves reads and unkeyed writes alone, and refuses a malformed key", async () => {
		let runs = 0;
		const effect = () => {
			runs++;
			return { ok: true as const, data: null };
		};
		await update("read-1", { id: "p1" }, effect, "query");
		await update("read-1", { id: "p1" }, effect, "query");
		await update(undefined, { id: "p1" }, effect);
		await update(undefined, { id: "p1" }, effect);
		expect(runs).toBe(4);
		expect(
			await db.restIdempotencyKey.count({ where: { key: "read-1" } }),
		).toBe(0);
		const bad = await update("not a key", { id: "p1" }, effect);
		expect((bad as { error: TRPCError }).error.code).toBe("BAD_REQUEST");
	});
});
