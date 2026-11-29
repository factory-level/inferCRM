const memberWrites = new Set([
	"activities.create",
	"activities.complete",
	"companies.create",
	"companies.update",
	"companies.restore",
	"companies.bulkRestore",
	"companies.bulkAssignOwner",
	"companies.setPrimaryContact",
	"companies.enrich",
	"companies.bulkEnrich",
	"companies.research",
	"contacts.create",
	"contacts.update",
	"contacts.restore",
	"contacts.bulkRestore",
	"contacts.bulkAssignOwner",
	"contacts.bulkSetCompany",
	"contacts.decideFact",
	"contacts.enrich",
	"contacts.bulkEnrich",
	"deals.create",
	"deals.update",
	"deals.restore",
	"deals.bulkRestore",
	"deals.setStage",
	"deals.attachContact",
	"deals.setContactRole",
	"deals.bulkAssignOwner",
	"deals.bulkSetStage",
	"savedViews.create",
	"savedViews.update",
	"conversations.save",
	"conversations.markRead",
	"conversations.rateBuilderResponse",
]);

const memberInvocations = new Set(["agents.runNow", "agents.retryRun"]);

export function canUseInferopsProcedure(
	role: string,
	path: string,
	type: string,
): boolean {
	if (
		!["owner", "admin", "member", "viewer"].includes(role) ||
		path.startsWith("apiKeys.") ||
		path.startsWith("sso.") ||
		path === "workspace.setMemberRole"
	)
		return false;
	if (type === "query") return true;
	if (type !== "mutation") return false;
	if (role === "owner" || role === "admin") return true;
	return (
		role === "member" && (memberWrites.has(path) || memberInvocations.has(path))
	);
}
