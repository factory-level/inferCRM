import { describe, expect, it } from "bun:test";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { agentCrmProceduresAllowed } from "@crm/auth/inferops-procedures";
import {
	BRIDGE_AUDIENCE,
	BRIDGE_ISSUER,
	repFromCrm,
} from "../agent/channels/eve";
import { APP_AUTH } from "../agent/lib/app-auth";
import { allowsCrmProcedure, CRM_REFUSAL } from "../agent/lib/crm-authority";
import listCustomerContacts from "../agent/tools/list_customer_contacts";
import setCustomerContact from "../agent/tools/set_customer_contact";

const SECRET = "test-secret-at-least-long-enough-to-be-a-secret";

function decisions(granted: readonly string[]): InferopsCrmDecisions {
	return Object.fromEntries(
		inferopsCrmPermissions.map((p) => [p, granted.includes(p)]),
	) as InferopsCrmDecisions;
}

const READS = ["crm-company:read", "crm-contact:read", "crm-deal:read"];

type Claim = string | number | readonly string[];

async function bridgeAuth(extra: Record<string, Claim>) {
	const now = Math.floor(Date.now() / 1000);
	const encode = (value: Record<string, Claim>) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const input = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
		iss: BRIDGE_ISSUER,
		aud: BRIDGE_AUDIENCE,
		sub: "user_123",
		email: "rep@example.test",
		name: "Rep",
		iat: now,
		nbf: now - 5,
		exp: now + 60,
		...extra,
	})}`;
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(SECRET),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(input),
	);
	const token = `${input}.${Buffer.from(signature).toString("base64url")}`;
	const auth = await repFromCrm(SECRET)(
		new Request("https://agent.example.test/eve/v1/session", {
			method: "POST",
			headers: { authorization: `Bearer ${token}` },
		}),
	);
	if (!auth || auth instanceof Response) throw new Error("not authenticated");
	return auth;
}

type Ctx = Parameters<typeof allowsCrmProcedure>[0];
type Current = Ctx["session"]["auth"]["current"];

function ctx(current: Current): Ctx {
	return { session: { auth: { current } } };
}

type ToolInput = {
	action?: string;
	companyId: string;
	contactId?: string;
};
type Tool = { execute: (input: ToolInput, ctx: Ctx) => Promise<unknown> };
const setTool = setCustomerContact as unknown as Tool;
const listTool = listCustomerContacts as unknown as Tool;

describe("the caller's CRM decision at the agent tool boundary", () => {
	it("a read-only InferOps principal may list and may not change links", async () => {
		const allowed = agentCrmProceduresAllowed("member", decisions(READS));
		expect(allowed).toEqual(["companies.contacts", "contactGroups.list"]);
		const auth = await bridgeAuth({
			crmAuthority: "inferops",
			crmAllowed: allowed,
		});
		expect(allowsCrmProcedure(ctx(auth), "companies.contacts")).toBe(true);
		for (const action of ["link", "set_group", "unlink"]) {
			expect(
				await setTool.execute(
					{ action, companyId: "c1", contactId: "p1" },
					ctx(auth),
				),
			).toEqual({ ok: false, refused: CRM_REFUSAL });
		}
	});

	it("an owner with crm-company:update may change links", async () => {
		const allowed = agentCrmProceduresAllowed(
			"owner",
			decisions([...READS, "crm-company:update"]),
		);
		const auth = await bridgeAuth({
			crmAuthority: "inferops",
			crmAllowed: allowed,
		});
		expect(allowsCrmProcedure(ctx(auth), "companies.linkContact")).toBe(true);
		expect(allowsCrmProcedure(ctx(auth), "companies.unlinkContact")).toBe(true);
	});

	it("a member with crm-company:update still may not, as in the API", () => {
		expect(
			agentCrmProceduresAllowed(
				"member",
				decisions([...READS, "crm-company:update"]),
			),
		).toEqual(["companies.contacts", "contactGroups.list"]);
	});

	it("a principal without the relationship reads may not even list", async () => {
		const auth = await bridgeAuth({
			crmAuthority: "inferops",
			crmAllowed: agentCrmProceduresAllowed(
				"owner",
				decisions(["crm-company:read"]),
			),
		});
		expect(await listTool.execute({ companyId: "c1" }, ctx(auth))).toEqual({
			ok: false,
			refused: CRM_REFUSAL,
		});
	});

	it("a bridge token without a CRM decision fails closed", async () => {
		const auth = await bridgeAuth({});
		expect(allowsCrmProcedure(ctx(auth), "companies.contacts")).toBe(false);
		expect(
			await setTool.execute(
				{ action: "link", companyId: "c1", contactId: "p1" },
				ctx(auth),
			),
		).toEqual({ ok: false, refused: CRM_REFUSAL });
	});

	it("a native install's rep keeps the API's native rules", async () => {
		const auth = await bridgeAuth({ crmAuthority: "native" });
		expect(allowsCrmProcedure(ctx(auth), "companies.linkContact")).toBe(true);
	});

	it("unattended runs read but never change links; other callers get nothing", () => {
		const automated = ctx(APP_AUTH);
		expect(allowsCrmProcedure(automated, "companies.contacts")).toBe(true);
		expect(allowsCrmProcedure(automated, "companies.linkContact")).toBe(false);
		const dev = ctx({
			attributes: { crmAuthority: "native" },
			authenticator: "local-dev",
			principalId: "local-dev",
			principalType: "local-dev",
		});
		expect(allowsCrmProcedure(dev, "companies.contacts")).toBe(false);
	});
});
