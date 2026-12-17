import { db } from "@crm/db";
import {
	CustomerContactError,
	linkCustomerContact,
	setCustomerContactGroup,
	unlinkCustomerContact,
} from "@crm/db/customer-contacts";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { changeWrite } from "../lib/approval";
import { allowsCrmProcedure, CRM_REFUSAL } from "../lib/crm-authority";
import { focusOn } from "../lib/focus";

export default defineTool({
	description:
		"Link a contact to a customer (a company record), put them in one of the instance's contact groups, or unlink them. Use list_customer_contacts first for the group ids. Linking keeps the contact's existing group unless you give one. Unlinking removes the link, never the contact, and refuses the primary contact and a contact who works at that customer.",
	inputSchema: z.object({
		action: z.enum(["link", "set_group", "unlink"]),
		companyId: z.string().describe("The id of the company."),
		contactId: z.string().describe("The id of the contact."),
		groupId: z
			.string()
			.nullable()
			.optional()
			.describe("The contact group's id, or null for no group."),
	}),
	approval: changeWrite(),
	async execute({ action, companyId, contactId, groupId }, ctx) {
		const procedure =
			action === "unlink"
				? "companies.unlinkContact"
				: action === "set_group"
					? "companies.setContactGroup"
					: "companies.linkContact";
		if (!allowsCrmProcedure(ctx, procedure)) {
			return { ok: false as const, refused: CRM_REFUSAL };
		}
		focusOn({ companyId });
		try {
			if (action === "unlink") {
				return await unlinkCustomerContact(db, { companyId, contactId });
			}
			if (action === "set_group") {
				return await setCustomerContactGroup(db, {
					companyId,
					contactId,
					groupId: groupId ?? null,
				});
			}
			return await linkCustomerContact(db, { companyId, contactId, groupId });
		} catch (error) {
			if (error instanceof CustomerContactError) {
				return { ok: false as const, refused: error.message };
			}
			throw error;
		}
	},
});
