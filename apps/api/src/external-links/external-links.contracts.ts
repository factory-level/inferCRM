import { z } from "zod";

export const EXTERNAL_LINK_SYSTEM = "inferops";

export const externalLinkObjectType = z.enum(["company", "deal", "contact"]);
export type ExternalLinkObjectType = z.infer<typeof externalLinkObjectType>;

export const externalLinkSubjectKind = z.enum([
	"project",
	"work_item",
	"location",
]);
export type ExternalLinkSubjectKind = z.infer<typeof externalLinkSubjectKind>;

const ADDRESS_SEGMENTS = {
	project: ["project"],
	work_item: ["issue", "project"],
	location: ["location"],
} as const satisfies Record<ExternalLinkSubjectKind, readonly string[]>;

const inferopsAddress =
	/^inferops:\/\/[^/\s.]+\.[^/\s]+\/project\/(project|issue|location)\/[^/\s]+$/;

export const externalLinkCreateInput = z
	.object({
		objectType: externalLinkObjectType,
		objectId: z.string().trim().min(1).max(200),
		referenceId: z.guid(),
		subjectKind: externalLinkSubjectKind,
		subjectId: z.guid(),
		address: z.string().trim().max(500).regex(inferopsAddress, {
			message: "The address is not an InferOps project resource address.",
		}),
		label: z.string().trim().max(200).nullish(),
	})
	.superRefine((input, ctx) => {
		const segment = inferopsAddress.exec(input.address)?.[1];
		const allowed: readonly string[] = ADDRESS_SEGMENTS[input.subjectKind];
		if (segment && !allowed.includes(segment)) {
			ctx.addIssue({
				code: "custom",
				path: ["address"],
				message: "The address does not name the subject kind.",
			});
		}
	});

export type ExternalLinkCreateInput = z.infer<typeof externalLinkCreateInput>;

export const externalLinkReferenceInput = z.object({
	referenceId: z.guid(),
});

export const externalLinkListInput = z.object({
	objectType: externalLinkObjectType,
	objectId: z.string().trim().min(1).max(200),
});

export type ExternalLinkListInput = z.infer<typeof externalLinkListInput>;

export const externalLinkOutput = z.object({
	id: z.string(),
	objectType: externalLinkObjectType,
	objectId: z.string(),
	system: z.string(),
	referenceId: z.string(),
	subjectKind: externalLinkSubjectKind,
	subjectId: z.string(),
	address: z.string(),
	label: z.string().nullable(),
	createdAt: z.string(),
});

export type ExternalLink = z.infer<typeof externalLinkOutput>;

export const externalLinkCreateOutput = z.object({
	externalLink: externalLinkOutput,
	created: z.boolean(),
});

export const externalLinkRemoveOutput = z.object({ removed: z.boolean() });

export const externalLinkListOutput = z.array(externalLinkOutput);

export const externalLinkResolveOutput = z.object({ href: z.string() });

const webHref = z.url({ protocol: /^https?$/ });

export const inferopsResolveAnswer = z.object({
	v: z.literal(1),
	href: webHref,
});

export const inferopsRemoveAnswer = z.object({
	removed: z.boolean(),
	backLink: z.enum(["written", "removed", "failed", "none"]),
});
