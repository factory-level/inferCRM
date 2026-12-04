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
let answer: (path: string) => Promise<Response | null> = async () => null;

const inferops: InferopsClient = {
	isServiceCaller: async (caller) => caller.sessionId === service.sessionId,
	requestAs: async (_person, path, init) => {
		calls.push({ path, init });
		return answer(path);
	},
};

const links = new ExternalLinksService(db, inferops);

let companyId: string;

function linkInput(referenceId: string = randomUUID()) {
	const subjectId = randomUUID();
	return externalLinkCreateInput.parse({
		objectType: "company",
		objectId: companyId,
		referenceId,
		subjectKind: "work_item",
		subjectId,
		address: `inferops://acme.ops/project/issue/${subjectId}`,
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
	await db.externalLinkRemoval.deleteMany({});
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

	it("refuses an InferOps value: a create carries ids and the address only", () => {
		const parsed = externalLinkCreateInput.safeParse({
			...linkInput(),
			label: "12 Harbour Road",
		});
		expect(parsed.success).toBe(false);
	});

	it.each([
		["uppercase removal, then a lowercase create", "upper", "lower"],
		["lowercase removal, then an uppercase create", "lower", "upper"],
	])(
		"treats ids that differ only in case as one: %s ends with no link",
		async (_name, removeCase, createCase) => {
			const input = linkInput();
			const spell = (id: string, c: string) =>
				c === "upper" ? id.toUpperCase() : id.toLowerCase();
			await links.removeReference(
				service,
				spell(input.referenceId, removeCase),
			);

			await expect(
				links.create(service, {
					...input,
					referenceId: spell(input.referenceId, createCase),
				}),
			).rejects.toMatchObject({ status: 409 });
			expect(
				await db.externalLink.count({
					where: {
						referenceId: { equals: input.referenceId, mode: "insensitive" },
					},
				}),
			).toBe(0);
		},
	);

	it("removes a link created in one case by its id in the other", async () => {
		const input = linkInput();
		await links.create(service, {
			...input,
			referenceId: input.referenceId.toUpperCase(),
		});

		const result = await links.removeReference(service, input.referenceId);

		expect(result.removed).toBe(true);
		expect(
			await db.externalLink.count({
				where: {
					referenceId: { equals: input.referenceId, mode: "insensitive" },
				},
			}),
		).toBe(0);
	});

	it("writes the reference id in lowercase", () => {
		const id = randomUUID();
		const parsed = externalLinkCreateInput.parse({
			...linkInput(id.toUpperCase()),
		});
		expect(parsed.referenceId).toBe(id);
	});

	it("refuses a create that arrives after its removal, and the link stays gone", async () => {
		const input = linkInput();
		await links.removeReference(service, input.referenceId);

		await expect(links.create(service, input)).rejects.toMatchObject({
			status: 409,
		});
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(0);
	});
});

const resolvesAs =
	(byReference: Record<string, () => Response>) => async (path: string) => {
		const address = new URL(`http://inferops${path}`).searchParams.get(
			"address",
		);
		const subjectId = address?.split("/").pop() ?? "";
		const reply = byReference[subjectId];
		return reply ? reply() : new Response(null, { status: 404 });
	};

const resolution = (title: string, href: string) =>
	Response.json({
		v: 1,
		descriptor: { label: title },
		destination: "page",
		href,
	});

describe("a person lists a record's links", () => {
	it("shows only what InferOps resolves for the person, with InferOps' title, newest first", async () => {
		await db.externalLink.deleteMany({ where: { objectId: companyId } });
		const older = linkInput();
		const newer = linkInput();
		const hidden = linkInput();
		const broken = linkInput();
		for (const input of [older, newer, hidden, broken]) {
			await links.create(service, input);
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		answer = resolvesAs({
			[older.subjectId]: () =>
				resolution("Older job", "https://work.example.test/1"),
			[newer.subjectId]: () =>
				resolution("Newer job", "https://work.example.test/2"),
			[hidden.subjectId]: () => new Response(null, { status: 403 }),
			[broken.subjectId]: () => new Response(null, { status: 500 }),
		});

		const result = await links.list(person, {
			objectType: "company",
			objectId: companyId,
		});

		expect(result.links.map((l) => l.title)).toEqual([
			"Newer job",
			"Older job",
		]);
		expect(result.links[0]?.href).toBe("https://work.example.test/2");
		expect(result.hidden).toBe(1);
		expect(result.unavailable).toBe(1);
		const sent = JSON.stringify(result);
		for (const input of [hidden, broken]) {
			expect(sent).not.toContain(input.referenceId);
			expect(sent).not.toContain(input.subjectId);
		}
	});

	it("counts an href that is not a web address as unavailable", async () => {
		await db.externalLink.deleteMany({ where: { objectId: companyId } });
		const input = linkInput();
		await links.create(service, input);
		answer = async () =>
			Response.json({
				v: 1,
				descriptor: { label: "x" },
				href: "javascript:alert(1)",
			});

		const result = await links.list(person, {
			objectType: "company",
			objectId: companyId,
		});

		expect(result).toEqual({ links: [], hidden: 0, unavailable: 1 });
	});

	it("names every link unavailable when InferOps is not connected", async () => {
		await db.externalLink.deleteMany({ where: { objectId: companyId } });
		await links.create(service, linkInput());
		answer = async () => null;

		const result = await links.list(person, {
			objectType: "company",
			objectId: companyId,
		});

		expect(result).toEqual({ links: [], hidden: 0, unavailable: 1 });
	});
});

describe("a person removes a link from the CRM", () => {
	it("asks InferOps first, then removes the row here", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () =>
			Response.json(
				{ removed: true, backLink: "removed", outcome: "removed" },
				{ status: 200 },
			);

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

	it("removes the row here when InferOps says the reference is already gone", async () => {
		const input = linkInput();
		await links.create(service, input);
		answer = async () =>
			Response.json({ removed: false, backLink: "removed", outcome: "gone" });

		const result = await links.remove(person, input.referenceId);

		expect(result.removed).toBe(true);
		expect(
			await db.externalLink.count({
				where: { referenceId: input.referenceId },
			}),
		).toBe(0);
	});

	it.each([
		["other-instance", "another InferOps instance"],
		["absent", "InferOps has no such reference"],
	])(
		"keeps the row and says why when InferOps answers %s",
		async (outcome, why) => {
			const input = linkInput();
			await links.create(service, input);
			answer = async () =>
				Response.json({ removed: false, backLink: "none", outcome });

			await expect(
				links.remove(person, input.referenceId),
			).rejects.toMatchObject({
				status: 409,
				message: expect.stringContaining(why),
			});
			expect(
				await db.externalLink.count({
					where: { referenceId: input.referenceId },
				}),
			).toBe(1);
		},
	);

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
