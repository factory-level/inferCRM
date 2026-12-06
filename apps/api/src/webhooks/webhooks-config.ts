const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

export const WEBHOOKS = {
	signature: { version: "v1" },
	delivery: {
		timeoutMs: 10 * SECOND_MS,
		leaseMs: 2 * MINUTE_MS,
		batchSize: 50,
		maxAttempts: 8,
		lastErrorMaxLength: 500,
	},
	backoff: {
		baseMs: MINUTE_MS,
		maxMs: 6 * HOUR_MS,
	},
} as const;

export function retryDelayMs(attempts: number): number {
	const exponent = Math.max(0, attempts - 1);
	return Math.min(
		WEBHOOKS.backoff.maxMs,
		WEBHOOKS.backoff.baseMs * 2 ** exponent,
	);
}
