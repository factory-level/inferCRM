import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { db } from "@crm/db";
import {
	APIError,
	createAuthMiddleware,
	getOAuthState,
	getSessionFromCtx,
} from "better-auth/api";
import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";
import { z } from "zod";
import { env } from "./env";
import {
	type CompanyApps,
	companyAppsSchema,
	crmSwitchPlan,
	spaceApps,
} from "./inferops-apps";
import {
	type InferopsCrmDecisions,
	inferopsCrmDecisionsSchema,
	inferopsCrmPermissions,
} from "./inferops-permissions";
import { WORKSPACE_ID } from "./organization";
import { createSecretBox } from "./secret-box";

const userSchema = z.object({
	id: z.string(),
	tenantId: z.string(),
	email: z.string().email(),
	name: z.string(),
	workspaces: z.array(
		z.object({
			workspaceId: z.string(),
			role: z.string(),
			deniedPermissions: z.array(z.string()).default([]),
		}),
	),
});
const grantSchema = z.object({
	token: z.string(),
	refreshToken: z.string(),
	user: userSchema,
});
const bindingSchema = grantSchema.extend({ issuer: z.string() });
const sessionResult = z.object({
	session: z.object({ id: z.string() }),
	user: z.object({ id: z.string() }),
});
const key = env.inferops
	? createHash("sha256").update(env.inferops.encryptionKey).digest("base64")
	: undefined;
const box = createSecretBox(key);
const exchanges = new AsyncLocalStorage<{
	credentials?: string;
	connectorUserId?: string;
}>();
export const withInferopsExchange = <T>(fn: () => T): T =>
	exchanges.run({}, fn);

export function requireInferopsExchange(): void {
	if (env.inferops && !exchanges.getStore()?.credentials)
		throw new APIError("FORBIDDEN", { message: "Use your company sign-in." });
}

export async function requireInferopsConnectorTarget(): Promise<void> {
	const exchange = exchanges.getStore();
	if (!env.inferops || !exchange || exchange.credentials) return;
	const admittedUserId = exchange.connectorUserId;
	const state = await getOAuthState();
	if (!admittedUserId || state?.link?.userId !== admittedUserId)
		throw new APIError("FORBIDDEN", {
			message: "Sign in with the account that started this connection.",
		});
}

export const INFEROPS_SERVICE_EMAIL = "inferops@service.localhost";

const purpose = "inferops-session-v1";
const decode = (value: string) =>
	bindingSchema.parse(JSON.parse(box!.decrypt(value, purpose)));
const encode = (value: z.infer<typeof bindingSchema>) =>
	box!.encrypt(JSON.stringify(value), purpose);

export function checkInferopsUser(user: z.infer<typeof userSchema>) {
	const cfg = env.inferops;
	const space = user.workspaces.find((w) => w.workspaceId === cfg?.spaceId);
	if (
		!cfg ||
		user.tenantId !== cfg.tenantId ||
		!space ||
		!["owner", "admin", "member", "viewer"].includes(space.role)
	) {
		throw new APIError("FORBIDDEN", {
			message: "This account does not have access to this CRM deployment.",
		});
	}
	return {
		user,
		role: space.role,
	};
}

async function request(path: string, init: RequestInit) {
	const cfg = env.inferops;
	if (!cfg) throw new Error("InferOps sign-in is not configured");
	const response = await fetch(`${cfg.issuer}${path}`, {
		...init,
		redirect: "error",
		signal: AbortSignal.timeout(10000),
	});
	return response;
}

async function admitInferopsUser(grant: z.infer<typeof bindingSchema>) {
	const admission = checkInferopsUser(grant.user);
	let response: Response;
	try {
		response = await request(
			`/auth/permissions?permissions=${encodeURIComponent(inferopsCrmPermissions.join(","))}`,
			{
				headers: {
					authorization: `Bearer ${grant.token}`,
					"x-space-id": env.inferops!.spaceId,
				},
			},
		);
	} catch {
		throw new APIError("SERVICE_UNAVAILABLE", {
			message: "Company permission checks are unavailable.",
		});
	}
	if (!response.ok)
		throw new APIError(
			response.status === 401
				? "UNAUTHORIZED"
				: response.status === 403
					? "FORBIDDEN"
					: "SERVICE_UNAVAILABLE",
			{
				message: `Company permission check failed (${response.status}).`,
			},
		);
	let permissions: InferopsCrmDecisions;
	try {
		permissions = inferopsCrmDecisionsSchema(
			env.inferops!.spaceId,
			admission.role,
		).parse(await response.json());
	} catch {
		throw new APIError("SERVICE_UNAVAILABLE", {
			message: "Company permission response is invalid for this CRM Space.",
		});
	}
	return {
		...admission,
		permissions,
		canWrite: inferopsCrmPermissions.some(
			(p) => /:(create|update|archive)$/.test(p) && permissions[p],
		),
		canManage: permissions["crm:manage"],
	};
}

export const inferopsProvider: GenericOAuthConfig | null = env.inferops
	? {
			providerId: "inferops",
			clientId: "infercrm",
			pkce: true,
			authorizationUrl: `${env.inferops.issuer}/authorize`,
			tokenUrl: `${env.inferops.issuer}/auth/token`,
			redirectURI: `${env.apiUrl}/api/auth/oauth2/callback/inferops`,
			getToken: async ({ code, codeVerifier }) => {
				if (!codeVerifier) throw new Error("Missing PKCE verifier");
				const response = await request("/auth/token", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						clientId: "infercrm",
						code,
						codeVerifier,
						redirectUri: `${env.apiUrl}/api/auth/oauth2/callback/inferops`,
					}),
				});
				if (!response.ok)
					throw new APIError("UNAUTHORIZED", {
						message: "Sign-in could not be completed.",
					});
				const grant = grantSchema.parse(await response.json());
				checkInferopsUser(grant.user);
				const exchange = exchanges.getStore();
				if (!exchange) throw new APIError("UNAUTHORIZED");
				exchange.credentials = encode({
					...grant,
					issuer: env.inferops!.issuer,
				});
				return { accessToken: exchange.credentials, scopes: [] };
			},
			getUserInfo: async (tokens) => {
				if (!tokens.accessToken) return null;
				const grant = decode(tokens.accessToken);
				if (grant.issuer !== env.inferops!.issuer) return null;
				const { user } = checkInferopsUser(grant.user);
				return {
					id: `${grant.issuer}|${user.id}`,
					name: user.name,
					email: user.email,
					emailVerified: false,
				};
			},
		}
	: null;

export async function bindInferopsSession(session: {
	id: string;
	userId: string;
}) {
	if (!env.inferops) return;
	const credentials = exchanges.getStore()?.credentials;
	if (!credentials)
		throw new APIError("FORBIDDEN", { message: "Use your company sign-in." });
	const grant = decode(credentials);
	if (grant.issuer !== env.inferops.issuer) throw new APIError("UNAUTHORIZED");
	const account = await db.account.findFirst({
		where: {
			userId: session.userId,
			providerId: "inferops",
			accountId: `${grant.issuer}|${grant.user.id}`,
		},
	});
	if (!account) throw new APIError("UNAUTHORIZED");
	checkInferopsUser(grant.user);
	await db.inferopsSession.create({
		data: { sessionId: session.id, credentials },
	});
	await db.member.updateMany({
		where: { userId: session.userId, organizationId: WORKSPACE_ID },
		data: { role: "member" },
	});
}

export async function validateInferopsSession(
	sessionId: string,
	userId: string,
) {
	if (!env.inferops) return null;
	const apiKey = await db.apikey.findUnique({
		where: { id: sessionId },
		select: { referenceId: true },
	});
	if (apiKey) {
		if (apiKey.referenceId !== userId) throw new APIError("UNAUTHORIZED");
		const service = await db.user.findUnique({
			where: { id: apiKey.referenceId },
			select: { email: true },
		});
		if (service?.email !== INFEROPS_SERVICE_EMAIL)
			throw new APIError("FORBIDDEN");
		return null;
	}
	const result = await db.$transaction(
		async (tx) => {
			await tx.$queryRaw`SELECT "sessionId" FROM "inferops_session" WHERE "sessionId"=${sessionId} FOR UPDATE`;
			const row = await tx.inferopsSession.findUnique({ where: { sessionId } });
			if (
				!row ||
				!(await tx.session.findFirst({
					where: { id: sessionId, userId },
					select: { id: true },
				}))
			)
				throw new APIError("UNAUTHORIZED", {
					message: "Use your company sign-in.",
				});
			let grant = decode(row.credentials);
			if (grant.issuer !== env.inferops!.issuer)
				throw new APIError("UNAUTHORIZED");
			let response = await request("/auth/session", {
				headers: { authorization: `Bearer ${grant.token}` },
			});
			if (response.status === 401) {
				response = await request("/auth/refresh", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						refreshToken: grant.refreshToken,
						transport: "bearer",
					}),
				});
				if (!response.ok)
					throw new APIError("UNAUTHORIZED", {
						message: "Your company session has ended.",
					});
				const refreshed = grantSchema.parse(await response.json());
				if (refreshed.user.id !== grant.user.id)
					throw new APIError("UNAUTHORIZED");
				grant = { ...refreshed, issuer: grant.issuer };
				await tx.inferopsSession.update({
					where: { sessionId },
					data: { credentials: encode(grant) },
				});
			} else {
				if (!response.ok)
					throw new APIError("SERVICE_UNAVAILABLE", {
						message: "Company sign-in is unavailable.",
					});
				const current = z
					.object({ user: userSchema })
					.parse(await response.json());
				if (current.user.id !== grant.user.id)
					throw new APIError("UNAUTHORIZED");
				grant.user = current.user;
			}
			let admission: Awaited<ReturnType<typeof admitInferopsUser>>;
			try {
				admission = await admitInferopsUser(grant);
			} catch (error) {
				if (error instanceof APIError) return { denied: error };
				throw error;
			}
			const nativeSession = await tx.session.findUniqueOrThrow({
				where: { id: sessionId },
				select: { userId: true },
			});
			await tx.member.updateMany({
				where: { userId: nativeSession.userId, organizationId: WORKSPACE_ID },
				data: { role: admission.canManage ? admission.role : "member" },
			});
			return { admission };
		},
		{ timeout: 20000 },
	);
	if (result.denied) throw result.denied;
	return result.admission;
}

export async function revokeInferopsSession(sessionId: string): Promise<void> {
	if (!env.inferops) return;
	await db.$transaction(
		async (tx) => {
			await tx.$queryRaw`SELECT "sessionId" FROM "inferops_session" WHERE "sessionId"=${sessionId} FOR UPDATE`;
			const row = await tx.inferopsSession.findUnique({
				where: { sessionId: sessionId },
			});
			if (row) {
				const grant = decode(row.credentials);
				const response = await request("/auth/sign-out", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ refreshToken: grant.refreshToken }),
				});
				if (!response.ok)
					throw new APIError("SERVICE_UNAVAILABLE", {
						message: "Sign-out failed. Try again.",
					});
			}
		},
		{ timeout: 20000 },
	);
}

export const inferopsAfter = createAuthMiddleware(async (ctx) => {
	if (!env.inferops || ctx.path !== "/get-session") return;
	const value = sessionResult.safeParse(ctx.context.returned);
	if (!value.success) return;
	try {
		await validateInferopsSession(value.data.session.id, value.data.user.id);
	} catch {
		return ctx.json(null);
	}
});

const socialLinkBody = z.object({
	provider: z.enum(["google", "microsoft", "slack"]),
});
const companySignInBody = z.object({ provider: z.literal("inferops") });

export const inferopsBefore = createAuthMiddleware(async (ctx) => {
	if (!env.inferops || !ctx.request) return;
	const connector =
		(ctx.path === "/link-social" &&
			socialLinkBody.safeParse(ctx.body).success) ||
		(ctx.path === "/callback/:id" &&
			["google", "microsoft", "slack"].includes(ctx.params?.id ?? "")) ||
		ctx.path === "/oauth2/callback/slack";
	if (connector) {
		const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
		if (!session) throw new APIError("UNAUTHORIZED");
		const admission = await validateInferopsSession(
			session.session.id,
			session.user.id,
		);
		if (!admission?.canManage) throw new APIError("FORBIDDEN");
		const exchange = exchanges.getStore();
		if (!exchange) throw new APIError("UNAUTHORIZED");
		exchange.connectorUserId = session.user.id;
		return;
	}
	if (
		ctx.path === "/sign-in/social" &&
		!companySignInBody.safeParse(ctx.body).success
	)
		throw new APIError("FORBIDDEN", { message: "Use your company sign-in." });
	if (ctx.path === "/sign-out") {
		const session = await getSessionFromCtx(ctx);
		if (session) {
			await revokeInferopsSession(session.session.id);
		}
		return;
	}
	if (ctx.path === "/callback/:id" && ctx.params?.id === "inferops") return;
	if (
		![
			"/get-session",
			"/sign-in/social",
			"/oauth2/callback/inferops",
			"/error",
			"/ok",
		].includes(ctx.path ?? "")
	) {
		throw new APIError("FORBIDDEN", {
			message: "Manage identity through your company account.",
		});
	}
});

async function companyAppsFor(
	sessionId: string,
	userId: string,
): Promise<{ apps: CompanyApps; token: string } | null> {
	if (!env.inferops) return null;
	await validateInferopsSession(sessionId, userId);
	const row = await db.inferopsSession.findUnique({ where: { sessionId } });
	if (!row) return null;
	const grant = decode(row.credentials);
	if (grant.issuer !== env.inferops.issuer) throw new APIError("UNAUTHORIZED");
	const response = await request("/auth/company", {
		headers: { authorization: `Bearer ${grant.token}` },
	});
	if (!response.ok) return null;
	const apps = companyAppsSchema.parse(await response.json());
	if (
		apps.tenantId !== env.inferops.tenantId ||
		apps.tenantId !== grant.user.tenantId
	)
		return null;
	return { apps, token: grant.token };
}

export async function inferopsCompanyApps(sessionId: string, userId: string) {
	const found = await companyAppsFor(sessionId, userId);
	if (!found || !env.inferops) return null;
	return spaceApps(found.apps, env.inferops.spaceId);
}

const activeSpaceSchema = z.object({
	activeSpaceId: z.string(),
	activeSpaceVersion: z.string().regex(/^[0-9]+$/),
});
const refusalSchema = z.object({
	error: z.object({ message: z.string() }),
});

export type ActiveSpaceSwitch =
	| {
			ok: true;
			plan: ReturnType<typeof crmSwitchPlan>;
			activeSpaceId: string;
			activeSpaceVersion: string;
	  }
	| { ok: false; status: number; message: string };

export async function inferopsSwitchActiveSpace(
	sessionId: string,
	userId: string,
	spaceId: string,
): Promise<ActiveSpaceSwitch> {
	const found = await companyAppsFor(sessionId, userId);
	if (!found || !env.inferops)
		return {
			ok: false,
			status: 503,
			message: "Your company account is unavailable.",
		};
	const response = await request("/auth/active-space", {
		method: "PUT",
		headers: {
			authorization: `Bearer ${found.token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({ spaceId }),
	});
	if (!response.ok) {
		const refusal = refusalSchema.safeParse(
			await response.json().catch(() => null),
		);
		return {
			ok: false,
			status: response.status,
			message: refusal.success
				? refusal.data.error.message
				: `The Space switch failed (${response.status}).`,
		};
	}
	const stored = activeSpaceSchema.parse(await response.json());
	return {
		ok: true,
		plan: crmSwitchPlan(found.apps, spaceId, env.inferops.spaceId),
		activeSpaceId: stored.activeSpaceId,
		activeSpaceVersion: stored.activeSpaceVersion,
	};
}

export async function isInferopsServiceCaller(
	sessionId: string,
	userId: string,
): Promise<boolean> {
	const apiKey = await db.apikey.findUnique({
		where: { id: sessionId },
		select: { referenceId: true },
	});
	if (!apiKey || apiKey.referenceId !== userId) return false;
	const service = await db.user.findUnique({
		where: { id: userId },
		select: { email: true },
	});
	return service?.email === INFEROPS_SERVICE_EMAIL;
}

export async function inferopsRequestAs(
	sessionId: string,
	userId: string,
	path: string,
	init: RequestInit = {},
): Promise<Response | null> {
	if (!env.inferops) return null;
	await validateInferopsSession(sessionId, userId);
	const row = await db.inferopsSession.findUnique({ where: { sessionId } });
	if (!row) return null;
	const grant = decode(row.credentials);
	if (grant.issuer !== env.inferops.issuer) throw new APIError("UNAUTHORIZED");
	const headers = new Headers(init.headers);
	headers.set("authorization", `Bearer ${grant.token}`);
	headers.set("x-space-id", env.inferops.spaceId);
	return request(path, { ...init, headers });
}
