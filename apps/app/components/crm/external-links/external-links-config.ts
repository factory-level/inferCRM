const MINUTE_MS = 60_000;

export const EXTERNAL_LINKS = {
	resolve: { staleMs: 5 * MINUTE_MS, retries: 1 },
} as const;
