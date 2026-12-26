const standaloneSections = new Set([
	"/tasks",
	"/companies/import",
	"/settings/tracking",
	"/settings/api-keys",
	"/settings/sso",
]);

export function hasWorkspaceSection(integrated: boolean, href: string) {
	return !integrated || !standaloneSections.has(href);
}
