export const PRISMA_ONLY_PARAMS = [
	"schema",
	"connection_limit",
	"pool_timeout",
	"pgbouncer",
	"statement_cache_size",
	"socket_timeout",
] as const;

export function bunSqlUrl(url: string): string {
	if (url === "") return url;
	const parsed = new URL(url);
	for (const name of PRISMA_ONLY_PARAMS) parsed.searchParams.delete(name);
	return parsed.toString();
}
