import "@crm/env/load";

const DEFAULT_API_URL = "http://localhost:3001";
const DEFAULT_APP_URL = "http://localhost:3000";
const DEFAULT_MICROSOFT_TENANT = "common";

const optional = (key: string): string | undefined => {
	const value = process.env[key];
	return value && value.length > 0 ? value : undefined;
};

const pair = (
	idKey: string,
	secretKey: string,
): { clientId: string; clientSecret: string } | undefined => {
	const clientId = optional(idKey);
	const clientSecret = optional(secretKey);

	if (!clientId || !clientSecret) {
		if (clientId || clientSecret) {
			throw new Error(`${idKey} and ${secretKey} must be set together.`);
		}
		return undefined;
	}

	return { clientId, clientSecret };
};

const googleCredentials = ():
	| { clientId: string; clientSecret: string }
	| undefined => pair("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");

const microsoftCredentials = ():
	| { clientId: string; clientSecret: string; tenantId: string }
	| undefined => {
	const credentials = pair("MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET");
	if (!credentials) return undefined;

	return {
		...credentials,
		tenantId: optional("MICROSOFT_TENANT_ID") ?? DEFAULT_MICROSOFT_TENANT,
	};
};

const slackCredentials = ():
	| { clientId: string; clientSecret: string }
	| undefined => pair("SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET");

const apiUrl =
	optional("API_URL") ?? optional("BETTER_AUTH_URL") ?? DEFAULT_API_URL;

const appUrls = (optional("APP_URL") ?? DEFAULT_APP_URL)
	.split(",")
	.map((origin) => origin.trim())
	.filter(Boolean);

const appUrl = appUrls[0] ?? DEFAULT_APP_URL;

const inferopsOrigin = optional("INFEROPS_AUTH_ORIGIN");
const inferops = inferopsOrigin
	? (() => {
			const issuer = new URL(inferopsOrigin);
			if (
				issuer.origin !== inferopsOrigin ||
				issuer.username ||
				issuer.password ||
				(issuer.protocol !== "https:" &&
					!(
						issuer.protocol === "http:" &&
						["localhost", "127.0.0.1", "[::1]"].includes(issuer.hostname)
					))
			)
				throw new Error(
					"INFEROPS_AUTH_ORIGIN must be a trusted HTTPS or loopback origin",
				);
			const tenantId = optional("INFERLAB_TENANT_ID");
			const spaceId = optional("INFEROPS_SPACE_ID");
			const encryptionKey = optional("BETTER_AUTH_SECRET");
			if (!tenantId || !spaceId || !encryptionKey || encryptionKey.length < 32)
				throw new Error(
					"InferOps sign-in requires tenant, Space, and encryption secret",
				);
			return { issuer: issuer.origin, tenantId, spaceId, encryptionKey };
		})()
	: undefined;

const inferopsPairing = (() => {
	const url = optional("INFEROPS_WEBHOOK_URL");
	const secret = optional("INFEROPS_WEBHOOK_SECRET");
	if (!inferops || !url || !secret || secret.length < 32) return undefined;
	try {
		const match =
			/^\/crm\/ingress\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
				new URL(url).pathname,
			);
		return match?.[1]
			? { connectionId: match[1].toLowerCase(), secret }
			: undefined;
	} catch {
		return undefined;
	}
})();

export const env = {
	environmentId: optional("INFERLAB_ENVIRONMENT_ID"),
	inferops,
	inferopsPairing,
	cookiePrefix: optional("CRM_AUTH_COOKIE_PREFIX") ?? "crm",
	apiUrl,
	appUrl,
	appOrigins: [...new Set(appUrls.map((url) => new URL(url).origin))],
	google: googleCredentials(),
	microsoft: microsoftCredentials(),
	slack: slackCredentials(),
	cookieDomain: optional("AUTH_COOKIE_DOMAIN"),
	trustedOrigins: [...new Set([...appUrls, apiUrl])],
	isProduction: process.env.NODE_ENV === "production",
} as const;

export function isGoogleConfigured(): boolean {
	return env.google !== undefined;
}

export function isMicrosoftConfigured(): boolean {
	return env.microsoft !== undefined;
}

export function isSlackConfigured(): boolean {
	return env.slack !== undefined;
}

export { apiUrl, appUrl };
