import type { Db } from "@crm/db";
import {
	CustomerContactError,
	createContactGroup,
	linkCustomerContact,
	listContactGroups,
	listCustomerContacts,
	removeContactGroup,
	setCustomerContactGroup,
	unlinkCustomerContact,
	updateContactGroup,
} from "@crm/db/customer-contacts";
import { CUSTOMER_CONTACTS } from "@crm/validation/customer-contacts";
import {
	BadRequestException,
	ConflictException,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";

async function translated<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		if (!(error instanceof CustomerContactError)) throw error;
		if (error.kind === "not-found") throw new NotFoundException(error.message);
		if (error.kind === "conflict") throw new ConflictException(error.message);
		throw new BadRequestException(error.message);
	}
}

@Injectable()
export class CustomerContactsService {
	constructor(@InjectDatabase() private readonly db: Db) {}

	sections(companyId: string) {
		return listCustomerContacts(this.db, companyId);
	}

	link(input: {
		companyId: string;
		contactId: string;
		groupId?: string | null;
	}) {
		return translated(() => linkCustomerContact(this.db, input));
	}

	setGroup(input: {
		companyId: string;
		contactId: string;
		groupId: string | null;
	}) {
		return translated(() => setCustomerContactGroup(this.db, input));
	}

	unlink(input: { companyId: string; contactId: string }) {
		return translated(() => unlinkCustomerContact(this.db, input));
	}

	groups() {
		return listContactGroups(this.db);
	}

	createGroup(input: { name: string }) {
		return translated(() =>
			createContactGroup(this.db, input, CUSTOMER_CONTACTS.maxGroups),
		);
	}

	updateGroup(input: { id: string; name?: string; position?: number }) {
		return translated(() => updateContactGroup(this.db, input));
	}

	removeGroup(id: string) {
		return translated(() => removeContactGroup(this.db, id));
	}
}
