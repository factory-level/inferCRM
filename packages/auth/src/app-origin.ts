export function fromAppOrigin(
	headers: Headers,
	appOrigins: readonly string[],
): boolean {
	const origin = headers.get("origin");
	if (!origin || !URL.canParse(origin)) return false;
	const parsed = new URL(origin);
	if (parsed.origin !== origin.replace(/\/$/, "")) return false;
	if (!appOrigins.includes(parsed.origin)) return false;
	const site = headers.get("sec-fetch-site");
	return site === null || site === "same-origin";
}
