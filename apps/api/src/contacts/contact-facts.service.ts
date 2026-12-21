import type { Db } from "@crm/db";
import {
	lastEmployerChange,
	type RecordFactResult,
	recordFact,
	writeBrief,
} from "@crm/facts/facts";
import { jobChangeNote } from "@crm/facts/job-change";
import { Injectable, NotFoundException } from "@nestjs/common";
import { ActivityStampService } from "../crm/activity-stamp.service";
import { InjectDatabase } from "../database/database.constants";
import type {
	ContactBriefInput,
	ContactFactInput,
	ContactJobChangeInput,
	JobChangeResult,
} from "./contacts.contracts";

@Injectable()
export class ContactFactsService {
	constructor(
		@InjectDatabase() private readonly db: Db,
		private readonly stamp: ActivityStampService,
	) {}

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

	async jobChange(
		input: ContactJobChangeInput,
		userId: string,
	): Promise<JobChangeResult> {
		const contact = await this.db.contact.findUnique({
			where: { id: input.id },
			select: { firstName: true, lastName: true, companyId: true },
		});
		if (!contact)
			throw new NotFoundException(`No contact with id ${input.id}.`);
		if (input.moveToCompanyId) await this.company(input.moveToCompanyId);

		const change = await lastEmployerChange(input.id);
		if (!change) {
			return {
				raised: false,
				reason: "No employer change on the facts for this contact.",
			};
		}

		const name = [contact.firstName, contact.lastName]
			.filter(Boolean)
			.join(" ");
		const note = jobChangeNote(name, change);
		const companyId = input.moveToCompanyId ?? contact.companyId;

		const activity = await this.db.$transaction(async (tx) => {
			if (input.moveToCompanyId) {
				await tx.contact.update({
					where: { id: input.id },
					data: { companyId: input.moveToCompanyId },
				});
			}
			return tx.activity.create({
				data: {
					type: "NOTE",
					subject: note.subject,
					body: note.body,
					occurredAt: new Date(),
					contactId: input.id,
					companyId,
					createdById: userId,
					meta: note.meta,
				},
				select: { id: true, createdAt: true },
			});
		});
		await this.stamp.touch(
			{ companyId, contactId: input.id },
			activity.createdAt,
		);

		return {
			raised: true,
			from: change.from,
			to: change.to,
			noteId: activity.id,
			moved: Boolean(input.moveToCompanyId),
		};
	}

	private async company(id: string): Promise<void> {
		const company = await this.db.company.findUnique({
			where: { id },
			select: { id: true },
		});
		if (!company) throw new NotFoundException(`No company with id ${id}.`);
	}

	private async found(id: string): Promise<void> {
		const contact = await this.db.contact.findUnique({
			where: { id },
			select: { id: true },
		});
		if (!contact) throw new NotFoundException(`No contact with id ${id}.`);
	}
}
