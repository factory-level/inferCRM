import { db } from "@crm/db";
import {
	listContactGroups,
	listCustomerContacts,
} from "@crm/db/customer-contacts";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { allowsCrmProcedure, CRM_REFUSAL } from "../lib/crm-authority";

export default defineTool({
	description:
		"List the people linked to one customer (a company record), grouped by their contact group, with the primary contact first. A contact can serve several customers, for example a property manager for three landlords; worksHere says whether the customer is also their employer. Also returns the contact groups this instance has configured. Free.",
	inputSchema: z.object({
		companyId: z.string().describe("The id of the company."),
	}),
	async execute({ companyId }, ctx) {
		if (!allowsCrmProcedure(ctx, "companies.contacts")) {
			return { ok: false as const, refused: CRM_REFUSAL };
		}
		const [sections, groups] = await Promise.all([
			listCustomerContacts(db, companyId),
			allowsCrmProcedure(ctx, "contactGroups.list")
				? listContactGroups(db)
				: Promise.resolve([]),
		]);
		return { companyId, sections, groups };
	},
});
