import { z } from "zod";
import { parse } from "./index";

export const REST_IDEMPOTENCY_HEADER = "idempotency-key";

export const restIdempotencyKey = z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/);

export const restIdempotencyJson = z.json();

export type RestIdempotencyJson = z.infer<typeof restIdempotencyJson>;

export const restIdempotencyOutcome = z.discriminatedUnion("ok", [
	z.object({ ok: z.literal(true), data: restIdempotencyJson }),
	z.object({
		ok: z.literal(false),
		code: z.enum([
			"BAD_REQUEST",
			"UNAUTHORIZED",
			"FORBIDDEN",
			"NOT_FOUND",
			"CONFLICT",
			"PRECONDITION_FAILED",
			"UNPROCESSABLE_CONTENT",
			"TOO_MANY_REQUESTS",
		]),
		message: z.string(),
	}),
]);

export type RestIdempotencyOutcome = z.infer<typeof restIdempotencyOutcome>;

export function parseRestIdempotencyKey(value: unknown): string | null {
	const result = restIdempotencyKey.safeParse(value);
	return result.success ? result.data : null;
}

export function parseRestIdempotencyOutcome(
	value: unknown,
): RestIdempotencyOutcome {
	return parse(restIdempotencyOutcome, value, "restIdempotencyOutcome");
}

export function parseRestIdempotencyInput(value: unknown): RestIdempotencyJson {
	return parse(restIdempotencyJson, value ?? null, "restIdempotencyInput");
}

export function restIdempotencyResult(
	data: unknown,
): RestIdempotencyOutcome | null {
	const result = restIdempotencyOutcome.safeParse({ ok: true, data });
	return result.success ? result.data : null;
}

export function restIdempotencyRefusal(
	code: string,
	message: string,
): RestIdempotencyOutcome | null {
	const result = restIdempotencyOutcome.safeParse({ ok: false, code, message });
	return result.success ? result.data : null;
}

const jsonRecord = z.record(z.string(), restIdempotencyJson);

export function canonicalJson(value: RestIdempotencyJson): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	const record = jsonRecord.safeParse(value);
	if (!record.success) return JSON.stringify(value);
	return `{${Object.keys(record.data)
		.sort()
		.map(
			(key) =>
				`${JSON.stringify(key)}:${canonicalJson(record.data[key] ?? null)}`,
		)
		.join(",")}}`;
}
