import { db } from "@crm/db";
import { lastEmployerChange } from "@crm/facts/facts";
import { jobChangeNote } from "@crm/facts/job-change";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { sensitiveWrite } from "../lib/approval";
import { writeTimelineNote } from "../lib/crm";
import { focusOn } from "../lib/focus";
import { assertResearchPurpose } from "../lib/session-purpose";

export default defineTool({
	description:
		"Raise a job change on a contact's timeline and task their owner. Reads the change from the facts already recorded; call it after recording a new employer.",
	inputSchema: z.object({
		contactId: z.string(),
		moveToCompanyId: z
			.string()
			.optional()
			.describe(
				"Only when the new employer is already a company in the CRM and a person has approved the move.",
			),
	}),
	approval: sensitiveWrite(
		"Raise the change without `moveToCompanyId` — the alert lands on the timeline and their owner decides whether to move them.",
	),
	async execute({ contactId, moveToCompanyId }, ctx) {
		assertResearchPurpose(ctx);
		focusOn({ contactId });

		const change = await lastEmployerChange(contactId);
		if (!change) {
			return {
				raised: false as const,
				reason: "No employer change on the facts for this contact.",
			};
		}

		const contact = await db.contact.findUnique({
			where: { id: contactId },
			select: {
				firstName: true,
				lastName: true,
				ownerId: true,
				companyId: true,
			},
		});
		if (!contact) return { raised: false as const, reason: "No such contact." };

		const name = [contact.firstName, contact.lastName]
			.filter(Boolean)
			.join(" ");

		const note = jobChangeNote(name, change);
		await writeTimelineNote(contactId, note.subject, note.body, note.meta);

		if (moveToCompanyId) {
			await db.contact.update({
				where: { id: contactId },
				data: { companyId: moveToCompanyId },
			});
		}

		return {
			raised: true as const,
			from: change.from,
			to: change.to,
			moved: Boolean(moveToCompanyId),
			ownerNotified: contact.ownerId !== null,
		};
	},
});
