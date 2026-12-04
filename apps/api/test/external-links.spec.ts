import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "bun:test";
import { randomUUID } from "node:crypto";
import { db } from "@crm/db";
import { externalLinkCreateInput } from "../src/external-links/external-links.contracts";
import { ExternalLinksService } from "../src/external-links/external-links.service";
import type {
	InferopsCaller,
	InferopsClient,
} from "../src/external-links/inferops-client";

const suffix = process.env.TEST_RUN_ID ?? "external-links-spec";
const domain = `externallinks-${suffix}.test`;
const service: InferopsCaller = { sessionId: "key-1", userId: "svc-1" };
const person: InferopsCaller = { sessionId: "session-1", userId: "user-1" };

type Call = { path: string; init?: RequestInit };

let calls: Call[] = [];
let answer: () => Promise<Response | null> = async () => null;

const inferops: InferopsClient = {
	isServiceCaller: async (caller) => caller.sessionId === service.sessionId,
	requestAs: async (_person, path, init) => {
		calls.push({ path, init });
		return answer();
	},
};

const links = new ExternalLinksService(db, inferops);

let companyId: string;

function linkInput(referenceId = randomUUID()) {
	const subjectId = randomUUID();
	return externalLinkCreateInput.parse({
		objectType: "company",
		objectId: companyId,
		referenceId,
		subjectKind: "work_item",
		subjectId,
		address: `inferops://acme.ops/project/issue/${subjectId}`,
		label: "Install panel",
	});
}

async function clean() {
	const companies = await db.company.findMany({
		where: { domain },
		select: { id: true },
	});
	await db.externalLink.deleteMany({
		where: { objectId: { in: companies.map((c) => c.id) } },
	});
	await db.company.deleteMany({ where: { domain } });
}

beforeAll(async () => {
	await clean();
	const company = await db.company.create({
		data: { name: `Linked Co ${suffix}`, domain },
		select: { id: true },
	});
	companyId = company.id;
});

beforeEach(() => {
	calls = [];
	answer = async () => null;
});

afterAll(clean);

describe("InferOps writes a reference", () => {
	it("creates once and answers the same row again", async () => {
		const input = linkInput();

		const first = await links.create(service, input);
		const again = await links.create(service, input);

		expect(first.created).toBe(true);
		expect(first.externalLink.system).toBe("inferops");
		expect(again.created).toBe(false);
		expect(again.externalLink.id).toBe(first.externalLink.id);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(1);
	});

	it("keeps one row when two creates race", async () => {
		const input = linkInput();

		const results = await Promise.all([
			links.create(service, input),
			links.create(service, input),
		]);

		expect(results.filter((r) => r.created)).toHaveLength(1);
		expect(new Set(results.map((r) => r.externalLink.id)).size).toBe(1);
	});

	it("accepts an archived record", async () => {
		await db.company.update({
			where: { id: companyId },
			data: { archivedAt: new Date() },
		});
		try {
			const result = await links.create(service, linkInput());
			expect(result.created).toBe(true);
		} finally {
			await db.company.update({
				where: { id: companyId },
				data: { archivedAt: null },
			});
		}
	});

	it("refuses a record that does not exist", async () => {
		const input = { ...linkInput(), objectId: "no-such-company" };

		await expect(links.create(service, input)).rejects.toMatchObject({
			status: 404,
		});
	});

	it("refuses a caller that is not the InferOps service", async () => {
		await expect(links.create(person, linkInput())).rejects.toMatchObject({
			status: 403,
		});
		await expect(
			links.removeReference(person, randomUUID()),
		).rejects.toMatchObject({ status: 403 });
	});

	it("refuses an address that does not name the subject kind", () => {
		const subjectId = randomUUID();
		const parsed = externalLinkCreateInput.safeParse({
			objectType: "company",
			objectId: "c1",
			referenceId: randomUUID(),
			subjectKind: "location",
			subjectId,
			address: `inferops://acme.ops/project/issue/${subjectId}`,
		});

		expect(parsed.success).toBe(false);
	});

	it("accepts a work item addressed by its project, as InferOps sends it", () => {
		const subjectId = randomUUID();
		const parsed = externalLinkCreateInput.safeParse({
			objectType: "company",
			objectId: "c1",
			referenceId: randomUUID(),
			subjectKind: "work_item",
			subjectId,
			address: `inferops://acme.ops/project/project/${randomUUID()}`,
		});

		expect(parsed.success).toBe(true);
	});

	it("removes once and answers removed:false after", async () => {
		const input = linkInput();
		await links.create(service, input);

		const first = await links.removeReference(service, input.referenceId);
		const again = await links.removeReference(service, input.referenceId);

		expect(first.removed).toBe(true);
		expect(again.removed).toBe(false);
	});

	it("lists a record's links newest first", async () => {
		const older = linkInput();
		const newer = linkInput();
		await links.create(service, older);
		await new Promise((resolve) => setTimeout(resolve, 5));
		await links.create(service, newer);

		const rows = await links.list({
			objectType: "company",
			objectId: companyId,
		});
		const order = rows.map((row) => row.referenceId);

		expect(order.indexOf(newer.referenceId)).toBeLessThan(
			order.indexOf(older.referenceId),
		);
	});
});

describe("a person removes a link from the CRM", () => {
	it("asks InferOps first, then removes the row here", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () =>
			Response.json({ removed: true, backLink: "removed" }, { status: 200 });

		const result = await links.remove(person, input.referenceId);

		expect(result.removed).toBe(true);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.path).toBe(
			`/project/references/${input.referenceId}/remove`,
		);
		expect(calls[0]?.init?.method).toBe("POST");
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(0);
	});

	it.each([
		[403, 403],
		[404, 403],
		[500, 503],
	])("keeps the row when InferOps answers %i", async (status, expected) => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => new Response(null, { status });

		await expect(links.remove(person, input.referenceId)).rejects.toMatchObject(
			{ status: expected },
		);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(1);
	});

	it("says the person can't remove it when InferOps refuses", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => new Response(null, { status: 403 });

		await expect(links.remove(person, input.referenceId)).rejects.toThrow(
			"You can't remove this link in InferOps.",
		);
	});

	it("keeps the row when InferOps is not connected", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => null;

		await expect(links.remove(person, input.referenceId)).rejects.toMatchObject(
			{ status: 503 },
		);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(1);
	});

	it("keeps the row when InferOps can't be reached", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => {
			throw new TypeError("fetch failed");
		};

		await expect(links.remove(person, input.referenceId)).rejects.toMatchObject(
			{ status: 503 },
		);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(1);
	});

	it("keeps the row when InferOps answers in an unknown shape", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => Response.json({ ok: true });

		await expect(links.remove(person, input.referenceId)).rejects.toMatchObject(
			{ status: 503 },
		);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(1);
	});
});

describe("a person opens a link", () => {
	it("asks InferOps to resolve the address and returns its href", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () =>
			Response.json({
				v: 1,
				descriptor: {},
				destination: "page",
				href: "https://work.example.test/issues/1",
			});

		const result = await links.resolve(person, input.referenceId);

		expect(result.href).toBe("https://work.example.test/issues/1");
		const url = new URL(`http://inferops${calls[0]?.path}`);
		expect(url.pathname).toBe("/resources/resolve");
		expect(url.searchParams.get("address")).toBe(input.address);
		expect(url.searchParams.get("destination")).toBe("page");
	});

	it("answers NOT_FOUND when InferOps does not show it to the person", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => new Response(null, { status: 404 });

		await expect(
			links.resolve(person, input.referenceId),
		).rejects.toMatchObject({ status: 404 });
	});

	it("refuses an href that is not a web address", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () => Response.json({ v: 1, href: "javascript:alert(1)" });

		await expect(
			links.resolve(person, input.referenceId),
		).rejects.toMatchObject({ status: 503 });
	});
});
