import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { type InferopsDelegation } from "@crm/auth/inferops-delegation";
import {
	type InferopsCrmDecisions,
	inferopsCrmPermissions,
} from "@crm/auth/inferops-permissions";
import { db, FactBand, FactStatus } from "@crm/db";
import type { Evidence } from "@crm/facts/evidence";
import { NotFoundException } from "@nestjs/common";
import type { TRPCError } from "@trpc/server";
import type { MiddlewareOptions } from "nestjs-trpc";
import { ContactFactsService } from "../src/contacts/contact-facts.service";
import {
	contactBriefInput,
	contactFactInput,
} from "../src/contacts/contacts.contracts";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { AuthMiddleware } from "../src/trpc/middlewares/auth.middleware";
import type { RestIdempotency } from "../src/trpc/rest-idempotency";

const suffix = process.env.TEST_RUN_ID ?? "contact-facts-spec";
const emails = {
	blank: `blank.${suffix}@example.test`,
	owned: `owned.${suffix}@example.test`,
};

const facts = new ContactFactsService(db, new ActivityStampService(db));
const userId = `contact-facts-user-${suffix}`;
const domain = `globex-${suffix}.test`;
const ids = { blank: "", owned: "" };

const seen = (...kinds: Evidence["kind"][]): Evidence[] =>
	kinds.map((kind) => ({ kind, detail: `saw ${kind}` }));

const fact = (
	contactId: string,
	field: "title" | "linkedinUrl",
	value: string,
	evidence: Evidence[],
) => ({ id: contactId, field, value, evidence, method: "rest.test" });

async function clean() {
	await db.activity.deleteMany({ where: { createdById: userId } });
	await db.contact.deleteMany({
		where: { email: { in: Object.values(emails) } },
	});
	await db.company.deleteMany({ where: { domain } });
	await db.user.deleteMany({ where: { id: userId } });
}

beforeEach(async () => {
	await clean();
	await db.user.create({
		data: { id: userId, name: "Rep", email: `${userId}@example.test` },
	});
	ids.blank = (
		await db.contact.create({
			data: { firstName: "Blank", email: emails.blank },
			select: { id: true },
		})
	).id;
	ids.owned = (
		await db.contact.create({
			data: { firstName: "Owned", email: emails.owned, title: "VP Sales" },
			select: { id: true },
		})
	).id;
});

afterAll(clean);

const unusedIdempotency = {
	run: () => {
		throw new Error("No request here sends an idempotency key.");
	},
} as unknown as RestIdempotency;

describe("POST /contacts/{id}/facts", () => {
	it("stores nothing below the band floor", async () => {
		const result = await facts.record(
			fact(ids.blank, "title", "CTO", seen("employer-only")),
		);
		expect(result).toMatchObject({ stored: false, applied: false, band: null });
		expect(result.reason).toContain("Below the floor");
		expect(
			await db.contactFact.count({ where: { contactId: ids.blank } }),
		).toBe(0);
	});

	it("never overrides a field a person filled in", async () => {
		const result = await facts.record(
			fact(ids.owned, "title", "CEO", seen("profile.email-match")),
		);
		expect(result).toMatchObject({ stored: false, applied: false });
		expect(result.reason).toContain("A person already filled in title");
		const contact = await db.contact.findUniqueOrThrow({
			where: { id: ids.owned },
		});
		expect(contact.title).toBe("VP Sales");
	});

	it("applies VERIFIED evidence to the record", async () => {
		const url = "https://www.linkedin.com/in/blank";
		const result = await facts.record(
			fact(ids.blank, "linkedinUrl", url, seen("profile.email-match")),
		);
		expect(result).toMatchObject({
			stored: true,
			applied: true,
			band: FactBand.VERIFIED,
		});
		const contact = await db.contact.findUniqueOrThrow({
			where: { id: ids.blank },
		});
		expect(contact.linkedinUrl).toBe(url);
	});

	it("changes nothing for the same value from the same source", async () => {
		const input = fact(ids.blank, "title", "CTO", seen("profile.email-match"));
		await facts.record(input);
		const again = await facts.record(input);
		expect(again).toMatchObject({ stored: false, applied: false });
		expect(again.reason).toContain("Already on the record");
		expect(
			await db.contactFact.count({ where: { contactId: ids.blank } }),
		).toBe(1);
	});

	it("keeps a weaker value as a proposal, leaving the record alone", async () => {
		await facts.record(
			fact(ids.blank, "title", "CTO", seen("profile.email-match")),
		);
		const result = await facts.record(
			fact(ids.blank, "title", "CEO", seen("crm.signature-block")),
		);
		expect(result).toMatchObject({
			stored: true,
			applied: false,
			band: FactBand.PROBABLE,
		});
		const proposed = await db.contactFact.findFirstOrThrow({
			where: { contactId: ids.blank, value: "CEO" },
		});
		expect(proposed.status).toBe(FactStatus.PROPOSED);
		expect(proposed.sessionId).toBeNull();
		const contact = await db.contact.findUniqueOrThrow({
			where: { id: ids.blank },
		});
		expect(contact.title).toBe("CTO");
	});

	it("answers 404 for an unknown contact", async () => {
		expect(
			facts.record(
				fact("no-such-contact", "title", "CTO", seen("profile.email-match")),
			),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it("refuses an evidence kind the rules don't price", () => {
		expect(
			contactFactInput.safeParse({
				...fact(ids.blank, "title", "CTO", []),
				evidence: [{ kind: "gut-feeling", detail: "trust me" }],
			}).success,
		).toBe(false);
		expect(
			contactFactInput.safeParse(fact(ids.blank, "title", "CTO", [])).success,
		).toBe(false);
	});
});

describe("POST /contacts/{id}/brief", () => {
	const brief = (id: string, evidence: Evidence[]) => ({
		id,
		narrative: "Runs sales for the region.",
		sections: { currentRole: "VP Sales", previousRoles: ["AE"] },
		evidence,
	});

	it("writes a sourced brief", async () => {
		const result = await facts.brief(
			brief(ids.owned, seen("crm.thread-reply")),
		);
		expect(result).toMatchObject({ written: true });
		const stored = await db.contactBrief.findUniqueOrThrow({
			where: { contactId: ids.owned },
		});
		expect(stored.narrative).toBe("Runs sales for the region.");
		expect(stored.sessionId).toBeNull();
	});

	it("writes nothing below the band floor", async () => {
		const result = await facts.brief(brief(ids.owned, seen("employer-only")));
		expect(result.written).toBe(false);
		expect(
			await db.contactBrief.count({ where: { contactId: ids.owned } }),
		).toBe(0);
	});

	it("answers 404 for an unknown contact", async () => {
		expect(
			facts.brief(brief("no-such-contact", seen("crm.thread-reply"))),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it("refuses a brief with no evidence", () => {
		expect(contactBriefInput.safeParse(brief(ids.owned, [])).success).toBe(
			false,
		);
	});
});

describe("POST /contacts/{id}/job-change", () => {
	const moveEmployer = async () => {
		for (const employer of ["Acme", "Globex"]) {
			await facts.record({
				id: ids.blank,
				field: "employer",
				value: employer,
				evidence: seen("linkedin.employer-and-name"),
				method: "rest.test",
			});
		}
	};

	it("raises nothing without an employer change on the facts", async () => {
		expect(await facts.jobChange({ id: ids.blank }, userId)).toEqual({
			raised: false,
			reason: "No employer change on the facts for this contact.",
		});
		expect(await db.activity.count({ where: { contactId: ids.blank } })).toBe(
			0,
		);
	});

	it("notes the change on the timeline as the calling person", async () => {
		await moveEmployer();
		const result = await facts.jobChange({ id: ids.blank }, userId);
		expect(result).toMatchObject({
			raised: true,
			from: "Acme",
			to: "Globex",
			moved: false,
		});
		const note = await db.activity.findFirstOrThrow({
			where: { contactId: ids.blank },
		});
		expect(note).toMatchObject({
			type: "NOTE",
			subject: "Blank has moved to Globex",
			createdById: userId,
			meta: { source: "job-change", from: "Acme", to: "Globex" },
		});
		const contact = await db.contact.findUniqueOrThrow({
			where: { id: ids.blank },
		});
		expect(contact.lastActivityAt).not.toBeNull();
	});

	it("moves the contact to a company only when asked", async () => {
		await moveEmployer();
		const company = await db.company.create({
			data: { name: "Globex", domain },
			select: { id: true },
		});
		const result = await facts.jobChange(
			{ id: ids.blank, moveToCompanyId: company.id },
			userId,
		);
		expect(result).toMatchObject({ raised: true, moved: true });
		const contact = await db.contact.findUniqueOrThrow({
			where: { id: ids.blank },
		});
		expect(contact.companyId).toBe(company.id);
	});

	it("answers 404 for an unknown contact or company, changing nothing", async () => {
		await moveEmployer();
		expect(
			facts.jobChange({ id: "no-such-contact" }, userId),
		).rejects.toBeInstanceOf(NotFoundException);
		expect(
			facts.jobChange(
				{ id: ids.blank, moveToCompanyId: "no-such-company" },
				userId,
			),
		).rejects.toBeInstanceOf(NotFoundException);
		expect(await db.activity.count({ where: { contactId: ids.blank } })).toBe(
			0,
		);
	});
});

describe("a delegated request to a contact's facts, brief or job change", () => {
	const decisions = (allow: (p: string) => boolean): InferopsCrmDecisions =>
		Object.fromEntries(
			inferopsCrmPermissions.map((p) => [p, allow(p)]),
		) as InferopsCrmDecisions;

	const reads = (p: string) => p.endsWith(":read");
	const updates = (p: string) => reads(p) || p === "crm-contact:update";

	const delegation = (
		role: InferopsDelegation["role"],
		allow: (p: string) => boolean,
	): InferopsDelegation => ({
		user: {
			id: "delegated-person",
			name: "Delegated person",
			email: "delegated@example.test",
			emailVerified: false,
			image: null,
			createdAt: new Date(0),
			updatedAt: new Date(0),
		},
		role,
		permissions: decisions(allow),
		routes: new Set([
			"POST /contacts/{id}/facts",
			"POST /contacts/{id}/brief",
			"POST /contacts/{id}/job-change",
		]),
		connectionId: "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d",
		scopeVersion: 1,
	});

	async function refusal(
		path: string,
		route: string,
		granted: InferopsDelegation,
	): Promise<string | null> {
		const opts = {
			ctx: { session: null, delegation: granted },
			path,
			type: "mutation",
			meta: { openapi: { method: "POST", path: route } },
			input: undefined,
			getRawInput: async () => undefined,
			signal: undefined,
			next: () => Promise.resolve({ ok: true, data: null, marker: "x" }),
		} as unknown as MiddlewareOptions;
		try {
			await new AuthMiddleware(unusedIdempotency).use(opts);
			return null;
		} catch (error) {
			return (error as TRPCError).code;
		}
	}

	for (const [path, route] of [
		["contacts.recordFact", "/contacts/{id}/facts"],
		["contacts.writeBrief", "/contacts/{id}/brief"],
		["contacts.jobChange", "/contacts/{id}/job-change"],
	] as const) {
		it(`answers 403 to ${route} without crm-contact:update`, async () => {
			expect(await refusal(path, route, delegation("admin", reads))).toBe(
				"FORBIDDEN",
			);
		});

		it(`answers 403 to ${route} for a member, as every CRM write today`, async () => {
			expect(await refusal(path, route, delegation("member", updates))).toBe(
				"FORBIDDEN",
			);
		});

		it(`lets ${route} through for an admin with crm-contact:update`, async () => {
			expect(
				await refusal(path, route, delegation("admin", updates)),
			).toBeNull();
		});
	}
});
