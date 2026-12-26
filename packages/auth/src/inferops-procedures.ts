import type {
	InferopsCrmDecisions,
	InferopsCrmPermission,
} from "./inferops-permissions";

const relationshipReads: readonly InferopsCrmPermission[] = [
	"crm-company:read",
	"crm-contact:read",
	"crm-deal:read",
];
const queries = new Set([
	"workspace.get",
	"workspace.identity",
	"users.me",
	"users.list",
	"companies.list",
	"companies.byId",
	"companies.primaryRelationship",
	"companies.options",
	"companies.contacts",
	"contactGroups.list",
	"contacts.list",
	"contacts.byId",
	"contacts.primaryRelationship",
	"deals.list",
	"deals.byId",
	"deals.contactOptions",
	"pipelines.list",
	"enrichment.queue",
	"search.quick",
	"dashboard.summary",
	"fields.list",
	"fields.byKey",
	"fields.filters",
	"fields.coverage",
	"savedViews.list",
	"currency.settings",
	"settings.agentStatus",
	"settings.researchKey",
	"settings.agentModel",
	"settings.modelCatalog",
	"settings.archiveRetention",
	"workspace.members",
	"mcp.list",
	"mcp.get",
	"mcp.tools",
	"google.status",
	"microsoft.status",
	"slack.status",
	"externalLinks.list",
]);
const inferopsDecidedMutations = new Set(["externalLinks.remove"]);
const mutations = new Map<string, InferopsCrmPermission>(
	Object.entries({
		"workspace.update": "crm:manage",
		"settings.setResearchKey": "crm:manage",
		"settings.setAgentModel": "crm:manage",
		"settings.setArchiveRetention": "crm:manage",
		"currency.setReportingCurrency": "crm:manage",
		"currency.setManualRate": "crm:manage",
		"currency.removeManualRate": "crm:manage",
		"mcp.start": "crm:manage",
		"mcp.reconnect": "crm:manage",
		"mcp.disconnect": "crm:manage",
		"mcp.reviewTools": "crm:manage",

		"companies.create": "crm-company:create",
		"companies.update": "crm-company:update",
		"companies.archive": "crm-company:archive",
		"companies.bulkArchive": "crm-company:archive",
		"companies.restore": "crm-company:update",
		"companies.bulkRestore": "crm-company:update",
		"companies.bulkAssignOwner": "crm-company:update",
		"companies.setPrimaryContact": "crm-company:update",
		"companies.linkContact": "crm-company:update",
		"companies.setContactGroup": "crm-company:update",
		"companies.unlinkContact": "crm-company:update",
		"contactGroups.create": "crm:manage",
		"contactGroups.update": "crm:manage",
		"contactGroups.remove": "crm:manage",
		"contacts.create": "crm-contact:create",
		"contacts.update": "crm-contact:update",
		"contacts.archive": "crm-contact:archive",
		"contacts.bulkArchive": "crm-contact:archive",
		"contacts.restore": "crm-contact:update",
		"contacts.bulkRestore": "crm-contact:update",
		"contacts.bulkAssignOwner": "crm-contact:update",
		"contacts.bulkSetCompany": "crm-contact:update",
		"contacts.decideFact": "crm-contact:update",
		"contacts.recordFact": "crm-contact:update",
		"contacts.writeBrief": "crm-contact:update",
		"contacts.jobChange": "crm-contact:update",
		"deals.create": "crm-deal:create",
		"deals.update": "crm-deal:update",
		"deals.archive": "crm-deal:archive",
		"deals.bulkArchive": "crm-deal:archive",
		"deals.restore": "crm-deal:update",
		"deals.bulkRestore": "crm-deal:update",
		"deals.setStage": "crm-deal:update",
		"deals.attachContact": "crm-deal:update",
		"deals.detachContact": "crm-deal:update",
		"deals.setContactRole": "crm-deal:update",
		"deals.bulkAssignOwner": "crm-deal:update",
		"deals.bulkSetStage": "crm-deal:update",
	} satisfies Record<string, InferopsCrmPermission>),
);

const localConversationQueries = new Set([
	"conversations.list",
	"conversations.builderList",
	"conversations.builderResources",
	"conversations.builderById",
	"conversations.events",
]);
const localConversationMutations = new Set([
	"conversations.save",
	"conversations.markRead",
]);
const localBuilderMutations = new Set([
	"conversations.createBuilder",
	"conversations.submitBuilder",
	"conversations.answerBuilderQuestion",
	"conversations.answerBuilderApproval",
	"conversations.answerBuilderSessionLimit",
	"conversations.setBuilderPermissionMode",
	"conversations.rateBuilderResponse",
]);

export function canUseInferopsProcedure(
	role: string,
	path: string,
	type: string,
	permissions: InferopsCrmDecisions,
	localAgent = false,
): boolean {
	if (
		!["owner", "admin", "member", "viewer"].includes(role) ||
		!relationshipReads.every((p) => permissions[p] === true)
	)
		return false;
	if (localAgent && type === "query" && localConversationQueries.has(path))
		return true;
	if (localAgent && type === "mutation" && localConversationMutations.has(path))
		return true;
	if (localAgent && type === "mutation" && localBuilderMutations.has(path))
		return (
			["owner", "admin"].includes(role) && permissions["crm:manage"] === true
		);
	if (type === "query") {
		if (
			["users.list", "workspace.members"].includes(path) &&
			permissions["member:read"] !== true
		)
			return false;
		if (path.startsWith("mcp.") && permissions["crm:manage"] !== true)
			return false;
		return queries.has(path);
	}
	if (type === "mutation" && inferopsDecidedMutations.has(path)) return true;
	if (type !== "mutation" || !["owner", "admin"].includes(role)) return false;
	if (path === "contacts.create" && permissions["crm-company:create"] !== true)
		return false;
	const permission = mutations.get(path);
	return permission !== undefined && permissions[permission] === true;
}

export const AGENT_CRM_PROCEDURES = {
	"companies.contacts": "query",
	"contactGroups.list": "query",
	"companies.linkContact": "mutation",
	"companies.setContactGroup": "mutation",
	"companies.unlinkContact": "mutation",
} as const;

export type AgentCrmProcedure = keyof typeof AGENT_CRM_PROCEDURES;

export function agentCrmProceduresAllowed(
	role: string,
	permissions: InferopsCrmDecisions,
): AgentCrmProcedure[] {
	return (Object.keys(AGENT_CRM_PROCEDURES) as AgentCrmProcedure[]).filter(
		(path) =>
			canUseInferopsProcedure(
				role,
				path,
				AGENT_CRM_PROCEDURES[path],
				permissions,
			),
	);
}
