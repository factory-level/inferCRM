import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import {
	CustomerContactError,
	createContactGroup,
	isLinkedToCustomer,
} from "@crm/db/customer-contacts";
import {
	BadRequestException,
	ConflictException,
	NotFoundException,
	PreconditionFailedException,
} from "@nestjs/common";
import { AgentQueueService } from "../src/agent/agent-queue.service";
import { companyListInput } from "../src/companies/companies.contracts";
import { CompaniesService } from "../src/companies/companies.service";
import { CustomerContactsService } from "../src/companies/customer-contacts.service";
import { ContactsService } from "../src/contacts/contacts.service";
import { FieldsService } from "../src/fields/fields.service";

const suffix = process.env.TEST_RUN_ID ?? "customer-contacts-spec";
const domains = [1, 2, 3].map((n) => `landlord${n}-${suffix}.test`);
const managerDomain = `manager-${suffix}.test`;
const raceDomains = ["race-a", "race-b"].map((n) => `${n}-${suffix}.test`);
const groupNames = ["Owner", "Billing", "Property manager"].map(
	(name) => `${name} ${suffix}`,
);

const service = new CustomerContactsService(db);
const unused = {} as never;
const companies = new CompaniesService(
	db,
	unused,
	unused,
	unused,
	unused,
	unused,
	unused,
);

const contacts = new ContactsService(
	db,
	unused,
	unused,
	unused,
	unused,
	unused,
);

const listing = new CompaniesService(
	db,
	unused,
	new AgentQueueService(db),
	unused,
	unused,
	unused,
	new FieldsService(db, unused),
);

let landlords: string[] = [];
let managementCo: string;
let manager: string;
let owner: string;
let tenant: string;
let groups: Record<string, string> = {};

async function clean() {
	await db.contactGroup.deleteMany({
		where: {
			OR: [
				{ name: { in: groupNames } },
				{ name: { startsWith: `Race ${suffix}` } },
			],
		},
	});
	await db.contact.deleteMany({
		where: {
			company: { domain: { in: [...domains, managerDomain, ...raceDomains] } },
		},
	});
	await db.contact.deleteMany({ where: { lastName: `Orphan ${suffix}` } });
	await db.company.deleteMany({
		where: { domain: { in: [...domains, managerDomain, ...raceDomains] } },
	});
}

beforeAll(async () => {
	await clean();
	landlords = [];
	for (const [index, domain] of domains.entries()) {
		const company = await db.company.create({
			data: { name: `Landlord ${index + 1} ${suffix}`, domain },
			select: { id: true },
		});
		landlords.push(company.id);
	}
	const management = await db.company.create({
		data: { name: `Managers ${suffix}`, domain: managerDomain },
		select: { id: true },
	});
	managementCo = management.id;

	manager = (
		await db.contact.create({
			data: { firstName: "Pat", lastName: "Manager", companyId: managementCo },
			select: { id: true },
		})
	).id;
	owner = (
		await db.contact.create({
			data: {
				firstName: "Olive",
				lastName: "Owner",
				companyId: landlords[0] as string,
			},
			select: { id: true },
		})
	).id;
	tenant = (
		await db.contact.create({
			data: {
				firstName: "Tess",
				lastName: "Tenant",
				companyId: landlords[0] as string,
			},
			select: { id: true },
		})
	).id;

	groups = {};
	for (const name of groupNames) {
		const group = await service.createGroup({ name });
		groups[name.split(` ${suffix}`)[0] as string] = group.id;
	}
});

afterAll(clean);

describe("customer contacts", () => {
	it("a contact created at a company is linked to it", async () => {
		const sections = await service.sections(landlords[0] as string);
		const ids = sections.flatMap((s) => s.contacts.map((c) => c.id));
		expect(ids.sort()).toEqual([owner, tenant].sort());
		expect(sections.every((s) => s.group === null)).toBe(true);
	});

	it("one property manager serves three landlords, in their group", async () => {
		for (const landlord of landlords) {
			await service.link({
				companyId: landlord,
				contactId: manager,
				groupId: groups["Property manager"],
			});
		}
		for (const landlord of landlords) {
			const sections = await service.sections(landlord);
			const section = sections.find(
				(s) => s.group?.id === groups["Property manager"],
			);
			expect(section?.contacts.map((c) => c.id)).toEqual([manager]);
			expect(section?.contacts[0]?.worksHere).toBe(false);
		}
		const employer = await db.contact.findUnique({
			where: { id: manager },
			select: { companyId: true },
		});
		expect(employer?.companyId).toBe(managementCo);
	});

	it("the customers table counts linked contacts, not only employees", async () => {
		const listed = await listing.list(
			companyListInput.parse({ q: `Landlord 2 ${suffix}` }),
		);
		const row = listed.rows.find((r) => r.id === landlords[1]);
		expect(row?.contactCount).toBe(1);
	});

	it("linking again keeps the group unless a new one is given", async () => {
		const again = await service.link({
			companyId: landlords[1] as string,
			contactId: manager,
		});
		expect(again.groupId).toBe(groups["Property manager"] as string);
		const cleared = await service.link({
			companyId: landlords[1] as string,
			contactId: manager,
			groupId: null,
		});
		expect(cleared.groupId).toBeNull();
	});

	it("shows the primary contact's section first and the primary first in it, then groups by position", async () => {
		const landlord = landlords[0] as string;
		await service.setGroup({
			companyId: landlord,
			contactId: owner,
			groupId: groups.Billing as string,
		});
		await service.setGroup({
			companyId: landlord,
			contactId: tenant,
			groupId: groups.Owner as string,
		});
		await companies.setPrimaryContact(landlord, manager);
		const sections = await service.sections(landlord);
		expect(sections.map((s) => s.group?.id ?? null)).toEqual([
			groups["Property manager"] as string,
			groups.Owner as string,
			groups.Billing as string,
		]);
		expect(sections[0]?.contacts[0]).toMatchObject({
			id: manager,
			isPrimary: true,
		});
		const company = await db.company.findUnique({
			where: { id: landlord },
			select: { primaryContactId: true },
		});
		expect(company?.primaryContactId).toBe(manager);
	});

	it("withholds a linked primary contact employed elsewhere", async () => {
		const { id: person } = await db.contact.create({
			data: { firstName: "Lee", companyId: managementCo },
		});
		const customer = landlords[1] as string;
		await service.link({ companyId: customer, contactId: person });
		await companies.setPrimaryContact(customer, person);
		const { relationshipRevision } = await companies.primaryRelationship(
			customer,
			true,
		);
		await expect(
			contacts.primaryRelationship(person, customer, relationshipRevision),
		).rejects.toBeInstanceOf(NotFoundException);
		await companies.setPrimaryContact(customer, null);
		await service.unlink({ companyId: customer, contactId: person });
	});

	it("checks the expected relationship revision before changes and repeated assignments", async () => {
		const { id: person } = await db.contact.create({
			data: { firstName: "Lee", companyId: managementCo },
		});
		await companies.setPrimaryContact(managementCo, person, 0);
		const assigned = await companies.primaryRelationship(managementCo, true);
		expect(assigned).toMatchObject({
			relationshipRevision: 1,
			primaryContactId: person,
			withheld: [],
		});
		const hidden = await companies.primaryRelationship(managementCo, false);
		expect(hidden).not.toHaveProperty("primaryContactId");
		expect(hidden.withheld).toEqual(["primaryContactId"]);
		expect(
			await contacts.primaryRelationship(person, managementCo, 1),
		).toMatchObject({
			id: person,
			companyId: managementCo,
			relationshipRevision: 1,
			companyRevision: assigned.revision,
		});
		for (const target of [null, person]) {
			await expect(
				companies.setPrimaryContact(managementCo, target, 0),
			).rejects.toBeInstanceOf(PreconditionFailedException);
		}
		await companies.setPrimaryContact(managementCo, person, 1);
		expect(await companies.primaryRelationship(managementCo, true)).toEqual(
			assigned,
		);
		await companies.setPrimaryContact(managementCo, null, 1);
		expect(
			await companies.primaryRelationship(managementCo, true),
		).toMatchObject({
			relationshipRevision: 2,
			primaryContactId: null,
		});
		await expect(
			contacts.primaryRelationship(person, managementCo, 1),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it("refuses a primary contact who neither works there nor is linked", async () => {
		const orphan = await db.contact.create({
			data: { firstName: "Ora", lastName: `Orphan ${suffix}` },
			select: { id: true },
		});
		await expect(
			companies.setPrimaryContact(landlords[2] as string, orphan.id),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it("unlinking refuses the primary contact and an employee, and never deletes the contact", async () => {
		const landlord = landlords[0] as string;
		await expect(
			service.unlink({ companyId: landlord, contactId: manager }),
		).rejects.toBeInstanceOf(BadRequestException);
		await expect(
			service.unlink({ companyId: landlord, contactId: tenant }),
		).rejects.toBeInstanceOf(BadRequestException);

		const result = await service.unlink({
			companyId: landlords[2] as string,
			contactId: manager,
		});
		expect(result).toEqual({ ok: true, removed: true });
		const still = await db.contact.findUnique({ where: { id: manager } });
		expect(still).not.toBeNull();
		const sections = await service.sections(landlords[2] as string);
		expect(sections.flatMap((s) => s.contacts)).toEqual([]);
	});

	it("reports an unknown customer, contact or group as not found", async () => {
		await expect(
			service.link({ companyId: "missing", contactId: manager }),
		).rejects.toBeInstanceOf(NotFoundException);
		await expect(
			service.link({ companyId: landlords[0] as string, contactId: "missing" }),
		).rejects.toBeInstanceOf(NotFoundException);
		await expect(
			service.setGroup({
				companyId: landlords[0] as string,
				contactId: owner,
				groupId: "missing",
			}),
		).rejects.toBeInstanceOf(NotFoundException);
	});
});

describe("contact groups", () => {
	it("are listed in position order", async () => {
		const listed = (await service.groups()).filter((g) =>
			groupNames.includes(g.name),
		);
		expect(listed.map((g) => g.name)).toEqual(groupNames);
	});

	it("refuse a duplicate name", async () => {
		await expect(
			service.createGroup({ name: groupNames[0] as string }),
		).rejects.toBeInstanceOf(ConflictException);
	});

	it("refuse a group past the instance limit", async () => {
		const count = await db.contactGroup.count();
		await expect(
			createContactGroup(db, { name: `Extra ${suffix}` }, count),
		).rejects.toBeInstanceOf(CustomerContactError);
	});

	it("removing a group ungroups its contacts and keeps the links", async () => {
		const landlord = landlords[0] as string;
		const result = await service.removeGroup(groups.Billing as string);
		expect(result).toEqual({ ok: true, ungrouped: 1 });
		const sections = await service.sections(landlord);
		const ungrouped = sections.find((s) => s.group === null);
		expect(ungrouped?.contacts.map((c) => c.id)).toEqual([owner]);
	});
});

describe("concurrent writes", () => {
	const settledWithin = async (work: Promise<unknown>, ms: number) =>
		Promise.race([
			work.then(
				() => true,
				() => true,
			),
			new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms)),
		]);

	async function external() {
		const [customer, elsewhere] = await Promise.all(
			raceDomains.map((domain, index) =>
				db.company.create({
					data: { name: `Race ${index} ${suffix}`, domain },
					select: { id: true },
				}),
			),
		);
		const person = await db.contact.create({
			data: {
				firstName: "Rae",
				lastName: `Race ${suffix}`,
				companyId: elsewhere?.id,
			},
			select: { id: true },
		});
		await service.link({
			companyId: customer?.id as string,
			contactId: person.id,
		});
		return { customer: customer?.id as string, person: person.id };
	}

	afterAll(async () => {
		await db.contact.deleteMany({ where: { lastName: `Race ${suffix}` } });
		await db.company.deleteMany({ where: { domain: { in: raceDomains } } });
	});

	it("unlink waits for a primary assignment in flight, then refuses", async () => {
		const { customer, person } = await external();
		let unlink: Promise<unknown> = Promise.resolve();
		await db.$transaction(async (tx) => {
			await tx.company.update({
				where: { id: customer },
				data: { primaryContactId: person },
			});
			unlink = service.unlink({ companyId: customer, contactId: person });
			expect(await settledWithin(unlink, 300)).toBe(false);
		});
		await expect(unlink).rejects.toBeInstanceOf(BadRequestException);
		const primary = await db.companyContact.findMany({
			where: { companyId: customer, isPrimary: true },
			select: { contactId: true },
		});
		expect(primary).toEqual([{ contactId: person }]);
		await db.company.update({
			where: { id: customer },
			data: { primaryContactId: null },
		});
		await db.company.deleteMany({ where: { domain: { in: raceDomains } } });
	});

	it("a primary assignment waits for an unlink in flight, then refuses", async () => {
		const { customer, person } = await external();
		let assign: Promise<unknown> = Promise.resolve();
		await db.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT "id" FROM "company" WHERE "id" = ${customer} FOR NO KEY UPDATE`;
			await tx.$queryRaw`SELECT "id" FROM "contact" WHERE "id" = ${person} FOR NO KEY UPDATE`;
			await tx.companyContact.deleteMany({
				where: { companyId: customer, contactId: person },
			});
			assign = companies.setPrimaryContact(customer, person);
			expect(await settledWithin(assign, 300)).toBe(false);
		});
		await expect(assign).rejects.toBeInstanceOf(BadRequestException);
		expect(await isLinkedToCustomer(db, customer, person)).toBe(false);
		const company = await db.company.findUnique({
			where: { id: customer },
			select: { primaryContactId: true },
		});
		expect(company?.primaryContactId).toBeNull();
		await db.company.deleteMany({ where: { domain: { in: raceDomains } } });
	});

	it("unlink waits for an employer change in flight, then refuses", async () => {
		const { customer, person } = await external();
		let unlink: Promise<unknown> = Promise.resolve();
		await db.$transaction(async (tx) => {
			await tx.contact.update({
				where: { id: person },
				data: { companyId: customer },
			});
			unlink = service.unlink({ companyId: customer, contactId: person });
			expect(await settledWithin(unlink, 300)).toBe(false);
		});
		await expect(unlink).rejects.toBeInstanceOf(BadRequestException);
		expect(await isLinkedToCustomer(db, customer, person)).toBe(true);
	});

	it("a group creation waits for one in flight at the last slot, then refuses", async () => {
		const count = await db.contactGroup.count();
		let second: Promise<unknown> = Promise.resolve();
		await db.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('contactGroup:create', 0)) IS NULL AS locked`;
			await tx.contactGroup.create({
				data: { name: `Race ${suffix} A`, position: count },
			});
			second = createContactGroup(db, { name: `Race ${suffix} B` }, count + 1);
			expect(await settledWithin(second, 300)).toBe(false);
		});
		await expect(second).rejects.toBeInstanceOf(CustomerContactError);
		expect(await db.contactGroup.count()).toBe(count + 1);
	});
});
