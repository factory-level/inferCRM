import type { Db } from "@crm/db";
import {
	type RecordFactResult,
	recordFact,
	writeBrief,
} from "@crm/facts/facts";
import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import type { ContactBriefInput, ContactFactInput } from "./contacts.contracts";

@Injectable()
export class ContactFactsService {
	constructor(@InjectDatabase() private readonly db: Db) {}

	async record(input: ContactFactInput): Promise<RecordFactResult> {
		await this.found(input.id);
		return recordFact({
			contactId: input.id,
			field: input.field,
			value: input.value,
			evidence: input.evidence,
			method: input.method,
			sourceUrl: input.sourceUrl,
		});
	}

	async brief(
		input: ContactBriefInput,
	): Promise<{ written: boolean; score: number; reason?: string }> {
		await this.found(input.id);
		return writeBrief({
			contactId: input.id,
			narrative: input.narrative,
			sections: input.sections,
			evidence: input.evidence,
			sourceUrl: input.sourceUrl,
		});
	}

	private async found(id: string): Promise<void> {
		const contact = await this.db.contact.findUnique({
			where: { id },
			select: { id: true },
		});
		if (!contact) throw new NotFoundException(`No contact with id ${id}.`);
	}
}
