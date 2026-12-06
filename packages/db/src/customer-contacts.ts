import type { Db } from "./client";
import { Prisma } from "./generated/prisma/client";

type Reader = Db | Prisma.TransactionClient;

export type CustomerContactErrorKind = "not-found" | "refused" | "conflict";

export class CustomerContactError extends Error {
	constructor(
		readonly kind: CustomerContactErrorKind,
		message: string,
	) {
		super(message);
		this.name = "CustomerContactError";
	}
}

export interface GroupSummary {
	id: string;
	name: string;
	position: number;
}

export interface OwnerSummary {
	id: string;
	name: string;
	email: string;
	image: string | null;
}

export interface CustomerContactRow {
	id: string;
	firstName: string;
	lastName: string | null;
	email: string | null;
	phone: string | null;
	title: string | null;
	imageUrl: string | null;
	owner: OwnerSummary | null;
	isPrimary: boolean;
	worksHere: boolean;
	group: GroupSummary | null;
}

export interface CustomerContactSectionRow {
	group: { id: string; name: string } | null;
	contacts: Omit<CustomerContactRow, "group">[];
}

const CONTACT_SELECT = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	phone: true,
	title: true,
	imageUrl: true,
	companyId: true,
	owner: { select: { id: true, name: true, email: true, image: true } },
} as const;

function byName(
	a: Pick<CustomerContactRow, "firstName" | "lastName">,
	b: Pick<CustomerContactRow, "firstName" | "lastName">,
): number {
	return (
		(a.lastName ?? "").localeCompare(b.lastName ?? "") ||
		a.firstName.localeCompare(b.firstName)
	);
}

export function groupCustomerContacts(
	rows: CustomerContactRow[],
): CustomerContactSectionRow[] {
	const sections = new Map<string, CustomerContactSectionRow>();
	const positions = new Map<string, number>();
	for (const row of rows) {
		const key = row.group?.id ?? "";
		let section = sections.get(key);
		if (!section) {
			section = {
				group: row.group ? { id: row.group.id, name: row.group.name } : null,
				contacts: [],
			};
			sections.set(key, section);
			positions.set(key, row.group?.position ?? Number.POSITIVE_INFINITY);
		}
		const { group: _group, ...contact } = row;
		section.contacts.push(contact);
	}
	for (const section of sections.values()) {
		section.contacts.sort(
			(a, b) => Number(b.isPrimary) - Number(a.isPrimary) || byName(a, b),
		);
	}
	const hasPrimary = (s: CustomerContactSectionRow) =>
		s.contacts.some((c) => c.isPrimary);
	return [...sections.entries()]
		.sort(
			([ka, a], [kb, b]) =>
				Number(hasPrimary(b)) - Number(hasPrimary(a)) ||
				(positions.get(ka) ?? 0) - (positions.get(kb) ?? 0) ||
				(a.group?.name ?? "").localeCompare(b.group?.name ?? ""),
		)
		.map(([, section]) => section);
}

export async function listCustomerContacts(
	db: Db,
	companyId: string,
): Promise<CustomerContactSectionRow[]> {
	const links = await db.companyContact.findMany({
		where: { companyId, contact: { archivedAt: null } },
		select: {
			isPrimary: true,
			group: { select: { id: true, name: true, position: true } },
			contact: { select: CONTACT_SELECT },
		},
	});
	return groupCustomerContacts(
		links.map(({ contact, group, isPrimary }) => {
			const { companyId: employer, ...rest } = contact;
			return {
				...rest,
				isPrimary,
				worksHere: employer === companyId,
				group,
			};
		}),
	);
}

async function requireCompany(db: Reader, companyId: string) {
	const company = await db.company.findUnique({
		where: { id: companyId },
		select: { id: true, primaryContactId: true },
	});
	if (!company) {
		throw new CustomerContactError(
			"not-found",
			`No customer with id ${companyId}.`,
		);
	}
	return company;
}

async function requireContact(db: Reader, contactId: string) {
	const contact = await db.contact.findUnique({
		where: { id: contactId },
		select: { id: true, companyId: true },
	});
	if (!contact) {
		throw new CustomerContactError(
			"not-found",
			`No contact with id ${contactId}.`,
		);
	}
	return contact;
}

async function requireGroup(db: Db, groupId: string | null | undefined) {
	if (!groupId) return;
	const group = await db.contactGroup.findUnique({
		where: { id: groupId },
		select: { id: true },
	});
	if (!group) {
		throw new CustomerContactError(
			"not-found",
			`No contact group with id ${groupId}.`,
		);
	}
}

const LINK_SELECT = {
	companyId: true,
	contactId: true,
	groupId: true,
	isPrimary: true,
} as const;

export async function linkCustomerContact(
	db: Db,
	input: { companyId: string; contactId: string; groupId?: string | null },
) {
	await requireCompany(db, input.companyId);
	await requireContact(db, input.contactId);
	await requireGroup(db, input.groupId);
	const where = {
		companyId_contactId: {
			companyId: input.companyId,
			contactId: input.contactId,
		},
	};
	const existing = await db.companyContact.findUnique({
		where,
		select: LINK_SELECT,
	});
	const update = () =>
		db.companyContact.update({
			where,
			data: input.groupId === undefined ? {} : { groupId: input.groupId },
			select: LINK_SELECT,
		});
	if (existing) {
		return input.groupId === undefined ? existing : update();
	}
	return unlessDuplicate(
		() =>
			db.companyContact.create({
				data: {
					companyId: input.companyId,
					contactId: input.contactId,
					groupId: input.groupId ?? null,
				},
				select: LINK_SELECT,
			}),
		update,
	);
}

export async function setCustomerContactGroup(
	db: Db,
	input: { companyId: string; contactId: string; groupId: string | null },
) {
	await requireGroup(db, input.groupId);
	const link = await db.companyContact.findUnique({
		where: {
			companyId_contactId: {
				companyId: input.companyId,
				contactId: input.contactId,
			},
		},
		select: { companyId: true },
	});
	if (!link) {
		throw new CustomerContactError(
			"not-found",
			"That contact is not linked to this customer.",
		);
	}
	return db.companyContact.update({
		where: {
			companyId_contactId: {
				companyId: input.companyId,
				contactId: input.contactId,
			},
		},
		data: { groupId: input.groupId },
		select: LINK_SELECT,
	});
}

export async function unlinkCustomerContact(
	db: Db,
	input: { companyId: string; contactId: string },
) {
	await requireCompany(db, input.companyId);
	await requireContact(db, input.contactId);
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT "id" FROM "company" WHERE "id" = ${input.companyId} FOR NO KEY UPDATE`;
		await tx.$queryRaw`SELECT "id" FROM "contact" WHERE "id" = ${input.contactId} FOR NO KEY UPDATE`;
		const company = await requireCompany(tx, input.companyId);
		const contact = await requireContact(tx, input.contactId);
		if (company.primaryContactId === input.contactId) {
			throw new CustomerContactError(
				"refused",
				"That contact is the primary contact. Choose another primary contact first.",
			);
		}
		if (contact.companyId === input.companyId) {
			throw new CustomerContactError(
				"refused",
				"That contact works at this customer. Move them to another company first.",
			);
		}
		const removed = await tx.companyContact.deleteMany({
			where: { companyId: input.companyId, contactId: input.contactId },
		});
		return { ok: true as const, removed: removed.count > 0 };
	});
}

export async function isLinkedToCustomer(
	db: Reader,
	companyId: string,
	contactId: string,
): Promise<boolean> {
	const link = await db.companyContact.findUnique({
		where: { companyId_contactId: { companyId, contactId } },
		select: { contactId: true },
	});
	return link !== null;
}

const GROUP_SELECT = { id: true, name: true, position: true } as const;

function duplicateGroup(name: string): never {
	throw new CustomerContactError(
		"conflict",
		`A contact group is already called ${name}.`,
	);
}

export async function listContactGroups(db: Db): Promise<GroupSummary[]> {
	return db.contactGroup.findMany({
		orderBy: [{ position: "asc" }, { name: "asc" }],
		select: { id: true, name: true, position: true },
	});
}

async function unlessDuplicate<T>(
	work: () => Promise<T>,
	onDuplicate: () => Promise<T> | T,
): Promise<T> {
	try {
		return await work();
	} catch (error) {
		if (
			error instanceof Prisma.PrismaClientKnownRequestError &&
			error.code === "P2002"
		) {
			return onDuplicate();
		}
		throw error;
	}
}

export async function createContactGroup(
	db: Db,
	input: { name: string },
	maxGroups: number,
): Promise<GroupSummary> {
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('contactGroup:create', 0)) IS NULL AS locked`;
		const count = await tx.contactGroup.count();
		if (count >= maxGroups) {
			throw new CustomerContactError(
				"refused",
				`An instance has at most ${maxGroups} contact groups.`,
			);
		}
		return unlessDuplicate(
			() =>
				tx.contactGroup.create({
					data: { name: input.name, position: count },
					select: GROUP_SELECT,
				}),
			() => duplicateGroup(input.name),
		);
	});
}

export async function updateContactGroup(
	db: Db,
	input: { id: string; name?: string; position?: number },
): Promise<GroupSummary> {
	await requireGroup(db, input.id);
	return unlessDuplicate(
		() =>
			db.contactGroup.update({
				where: { id: input.id },
				data: { name: input.name, position: input.position },
				select: GROUP_SELECT,
			}),
		() => duplicateGroup(input.name ?? ""),
	);
}

export async function removeContactGroup(db: Db, id: string) {
	await requireGroup(db, id);
	const ungrouped = await db.companyContact.count({ where: { groupId: id } });
	await db.contactGroup.delete({ where: { id } });
	return { ok: true as const, ungrouped };
}
