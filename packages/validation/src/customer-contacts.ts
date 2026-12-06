import { z } from "zod";

export const CUSTOMER_CONTACTS = {
	groupNameMax: 60,
	maxGroups: 20,
} as const;

export const contactGroupName = z
	.string()
	.trim()
	.min(1)
	.max(CUSTOMER_CONTACTS.groupNameMax);

export const contactGroupOutput = z.object({
	id: z.string(),
	name: z.string(),
	position: z.number().int(),
});

export type ContactGroup = z.infer<typeof contactGroupOutput>;

export const contactGroupListOutput = z.array(contactGroupOutput);

export const contactGroupCreateInput = z.object({ name: contactGroupName });

export const contactGroupUpdateInput = z.object({
	id: z.string(),
	name: contactGroupName.optional(),
	position: z.number().int().min(0).optional(),
});

export const contactGroupIdInput = z.object({ id: z.string() });

export const contactGroupRemoveOutput = z.object({
	ok: z.literal(true),
	ungrouped: z.number().int().nonnegative(),
});

export const customerContactLinkInput = z.object({
	companyId: z.string(),
	contactId: z.string(),
	groupId: z.string().nullable().optional(),
});

export const customerContactGroupInput = z.object({
	companyId: z.string(),
	contactId: z.string(),
	groupId: z.string().nullable(),
});

export const customerContactUnlinkInput = z.object({
	companyId: z.string(),
	contactId: z.string(),
});

export const customerContactUnlinkOutput = z.object({
	ok: z.literal(true),
	removed: z.boolean(),
});

export const customerContactLinkOutput = z.object({
	companyId: z.string(),
	contactId: z.string(),
	groupId: z.string().nullable(),
	isPrimary: z.boolean(),
});

export const customerContactOutput = z.object({
	id: z.string(),
	firstName: z.string(),
	lastName: z.string().nullable(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
	title: z.string().nullable(),
	imageUrl: z.string().nullable(),
	owner: z
		.object({
			id: z.string(),
			name: z.string(),
			email: z.string(),
			image: z.string().nullable(),
		})
		.nullable(),
	isPrimary: z.boolean(),
	worksHere: z.boolean(),
});

export type CustomerContact = z.infer<typeof customerContactOutput>;

export const customerContactSectionOutput = z.object({
	group: z.object({ id: z.string(), name: z.string() }).nullable(),
	contacts: z.array(customerContactOutput),
});

export type CustomerContactSection = z.infer<
	typeof customerContactSectionOutput
>;

export const customerContactSectionsOutput = z.array(
	customerContactSectionOutput,
);
