export function requestPath(url: string): string {
	const path = url.split("?", 1)[0] ?? url;
	return path.startsWith("/api/auth/") || path === "/api/mcp/callback"
		? path
		: url;
}
