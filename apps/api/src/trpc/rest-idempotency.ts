import { createHash } from "node:crypto";
import type { Db } from "@crm/db";
import { lockIdempotencyKey } from "@crm/db/idempotency";
import {
	canonicalJson,
	parseRestIdempotencyOutcome,
	type RestIdempotencyJson,
	type RestIdempotencyOutcome,
	restIdempotencyRefusal,
	restIdempotencyResult,
} from "@crm/validation/rest-idempotency";
import { Injectable } from "@nestjs/common";
import { TRPCError } from "@trpc/server";
import type { MiddlewareResponse } from "nestjs-trpc";
import { InjectDatabase } from "../database/database.constants";

export const REST_IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type Claim =
	| { kind: "run" }
	| { kind: "replay"; outcome: RestIdempotencyOutcome };

export function restInputHash(input: RestIdempotencyJson): string {
	return createHash("sha256").update(canonicalJson(input)).digest("hex");
}

@Injectable()
export class RestIdempotency {
	constructor(@InjectDatabase() private readonly db: Db) {}

	async run(
		request: {
			userId: string;
			key: string;
			operation: string;
			input: RestIdempotencyJson;
		},
		next: () => MiddlewareResponse,
	): MiddlewareResponse {
		const inputHash = restInputHash(request.input);
		const claim = await this.claim(request, inputHash);
		if (claim.kind === "replay") {
			if (claim.outcome.ok) return { ok: true, data: claim.outcome.data };
			return {
				ok: false,
				error: new TRPCError({
					code: claim.outcome.code,
					message: claim.outcome.message,
				}),
			};
		}
		const result = await next();
		const outcome = result.ok
			? restIdempotencyResult(result.data)
			: result.error instanceof TRPCError
				? restIdempotencyRefusal(result.error.code, result.error.message)
				: null;
		if (outcome)
			await this.db.restIdempotencyKey.update({
				where: { userId_key: { userId: request.userId, key: request.key } },
				data: { state: "DONE", outcome, completedAt: new Date() },
			});
		return result;
	}

	private claim(
		request: { userId: string; key: string; operation: string },
		inputHash: string,
	): Promise<Claim> {
		return this.db.$transaction(async (tx) => {
			await lockIdempotencyKey(tx, `rest:${request.userId}:${request.key}`);
			const where = {
				userId_key: { userId: request.userId, key: request.key },
			};
			const existing = await tx.restIdempotencyKey.findUnique({ where });
			const expired =
				existing !== null &&
				Date.now() - existing.createdAt.getTime() > REST_IDEMPOTENCY_TTL_MS;
			if (existing && !expired) {
				if (
					existing.operation !== request.operation ||
					existing.inputHash !== inputHash
				)
					throw new TRPCError({
						code: "UNPROCESSABLE_CONTENT",
						message:
							"This idempotency key was already used for a different request.",
					});
				if (existing.state === "PENDING")
					throw new TRPCError({
						code: "CONFLICT",
						message:
							"An earlier request with this idempotency key has not finished, so its outcome is unknown.",
					});
				return {
					kind: "replay",
					outcome: parseRestIdempotencyOutcome(existing.outcome),
				};
			}
			if (existing) await tx.restIdempotencyKey.delete({ where });
			await tx.restIdempotencyKey.create({
				data: {
					userId: request.userId,
					key: request.key,
					operation: request.operation,
					inputHash,
				},
			});
			return { kind: "run" };
		});
	}
}
