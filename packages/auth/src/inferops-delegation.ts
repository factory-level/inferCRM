import { createHmac } from "node:crypto";
import { db } from "@crm/db";
import { WORKSPACE_ID } from "@crm/db/workspace";
import {
	INFEROPS_DELEGATION_HEADERS,
	INFEROPS_DELEGATION_INTROSPECT_PATH,
	type InferopsDelegationIntrospection,
	type PrimaryReadScope,
	parseInferopsDelegationIntrospection,
} from "@crm/validation/inferops-delegation";
import { env } from "./env";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "./inferops-permissions";

const DELEGATION_ROLES = ["owner", "admin", "member", "viewer"] as const;

const delegatedUserFields = {
	id: true,
	name: true,
	email: true,
	emailVerified: true,
	image: true,
	createdAt: true,
	updatedAt: true,
} as const;

export type InferopsDelegation = {
	user: {
		id: string;
		name: string;
		email: string;
		emailVerified: boolean;
		image: string | null;
		createdAt: Date;
		updatedAt: Date;
	};
	role: (typeof DELEGATION_ROLES)[number];
	permissions: InferopsCrmDecisions;
	routes: ReadonlySet<string>;
	connectionId: string;
	scopeVersion: number;
	primaryRead?: PrimaryReadScope;
};

export class InferopsDelegationError extends Error {
	constructor(
		readonly status: "UNAUTHORIZED" | "SERVICE_UNAVAILABLE",
		message: string,
	) {
		super(message);
		this.name = "InferopsDelegationError";
	}
}

const refused = () =>
	new InferopsDelegationError(
		"UNAUTHORIZED",
		"This bearer is not a live InferOps delegation for this CRM.",
	);

export function inferopsDelegationsEnabled(): boolean {
	return Boolean(env.inferops && env.inferopsPairing);
}

export function signDelegationIntrospection(
	secret: string,
	timestamp: string,
	body: string,
): string {
	return `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

export function bearerToken(authorization: string | undefined): string | null {
	const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? "");
	return match?.[1] ?? null;
}

export async function resolveInferopsDelegation(
	token: string,
	fetcher: typeof fetch = fetch,
): Promise<InferopsDelegation> {
	const inferops = env.inferops;
	const pairing = env.inferopsPairing;
	if (!inferops || !pairing) throw refused();

	const body = JSON.stringify({ token, permissions: inferopsCrmPermissions });
	const timestamp = String(Math.floor(Date.now() / 1000));
	let response: Response;
	try {
		response = await fetcher(
			`${inferops.issuer}${INFEROPS_DELEGATION_INTROSPECT_PATH}`,
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					[INFEROPS_DELEGATION_HEADERS.connection]: pairing.connectionId,
					[INFEROPS_DELEGATION_HEADERS.timestamp]: timestamp,
					[INFEROPS_DELEGATION_HEADERS.signature]: signDelegationIntrospection(
						pairing.secret,
						timestamp,
						body,
					),
				},
				body,
				redirect: "error",
				signal: AbortSignal.timeout(10000),
			},
		);
	} catch {
		throw new InferopsDelegationError(
			"SERVICE_UNAVAILABLE",
			"Company delegation checks are unavailable.",
		);
	}
	if (!response.ok)
		throw new InferopsDelegationError(
			"SERVICE_UNAVAILABLE",
			`Company delegation check failed (${response.status}).`,
		);
	let answer: InferopsDelegationIntrospection;
	try {
		answer = parseInferopsDelegationIntrospection(await response.json());
	} catch {
		throw new InferopsDelegationError(
			"SERVICE_UNAVAILABLE",
			"Company delegation response is invalid.",
		);
	}
	if (
		!answer.active ||
		answer.tenantId !== inferops.tenantId ||
		answer.spaceId !== inferops.spaceId ||
		Date.parse(answer.expiresAt) <= Date.now()
	)
		throw refused();
	const role = DELEGATION_ROLES.find((r) => r === answer.role);
	if (!role) throw refused();
	const decided = new Map(
		answer.decisions.map((d) => [d.permission, d.allowed] as const),
	);
	if (
		answer.decisions.length !== inferopsCrmPermissions.length ||
		!inferopsCrmPermissions.every((p) => decided.has(p))
	)
		throw new InferopsDelegationError(
			"SERVICE_UNAVAILABLE",
			"Company permission decisions do not match this CRM.",
		);
	const permissions = Object.freeze(
		Object.fromEntries(
			inferopsCrmPermissions.map((p) => [p, decided.get(p) === true]),
		),
	) as InferopsCrmDecisions;

	const [account, duplicate] = await db.account.findMany({
		take: answer.primaryRead ? 2 : 1,
		where: {
			providerId: "inferops",
			accountId: `${inferops.issuer}|${answer.sub}`,
		},
		select: { user: { select: delegatedUserFields } },
	});
	if (!account || duplicate) throw refused();
	if (answer.primaryRead) {
		const scope = answer.primaryRead;
		const route =
			scope.resource === "company"
				? "GET /companies/{id}/primary-relationship"
				: "GET /contacts/{id}/primary-relationship";
		if (
			scope.crmConnectionId !== pairing.connectionId ||
			answer.reads.length !== 1 ||
			answer.reads[0] !== route ||
			answer.writes.length !== 0
		)
			throw refused();
		const [member, binding] = await Promise.all([
			db.member.findFirst({
				where: {
					organizationId: WORKSPACE_ID,
					userId: account.user.id,
					role: "member",
				},
				select: { id: true },
			}),
			db.primaryWebhookBinding.findUnique({
				where: { id: 1 },
			}),
		]);
		if (
			!member ||
			!binding?.enabled ||
			binding.tenantId !== inferops.tenantId ||
			binding.spaceId !== inferops.spaceId ||
			binding.environmentId !== env.environmentId ||
			binding.connectionId !== scope.crmConnectionId ||
			binding.instanceId !== scope.instanceId ||
			binding.generation !== scope.generation ||
			Date.parse(answer.expiresAt) <= Date.now()
		)
			throw refused();
	}

	return {
		user: account.user,
		...(answer.primaryRead && { primaryRead: answer.primaryRead }),
		role,
		permissions,
		routes: new Set([...answer.reads, ...answer.writes]),
		connectionId: answer.connectionId,
		scopeVersion: answer.scopeVersion,
	};
}

export function delegationAllowsRoute(
	delegation: Pick<InferopsDelegation, "routes">,
	route: string | null,
): boolean {
	return route !== null && delegation.routes.has(route);
}
