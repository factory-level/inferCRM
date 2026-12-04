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

export const canonicalReferenceId = (id: string) => id.toLowerCase();

const referenceId = z.guid().transform(canonicalReferenceId);

const inferopsAddress =
	/^inferops:\/\/[^/\s.]+\.[^/\s]+\/project\/(project|issue|location)\/[^/\s]+$/;

export const externalLinkCreateInput = z
	.object({
		objectType: externalLinkObjectType,
		objectId: z.string().trim().min(1).max(200),
		referenceId,
		subjectKind: externalLinkSubjectKind,
		subjectId: z.guid(),
		address: z.string().trim().max(500).regex(inferopsAddress, {
			message: "The address is not an InferOps project resource address.",
		}),
	})
	.strict()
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

export const externalLinkReferenceInput = z.object({ referenceId });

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
	createdAt: z.string(),
});

export type ExternalLink = z.infer<typeof externalLinkOutput>;

export const externalLinkCreateOutput = z.object({
	externalLink: externalLinkOutput,
	created: z.boolean(),
});

export const externalLinkRemoveOutput = z.object({ removed: z.boolean() });

const webHref = z.url({ protocol: /^https?$/ });

export const visibleExternalLink = z.object({
	referenceId: z.string(),
	subjectKind: externalLinkSubjectKind,
	title: z.string(),
	href: webHref,
	createdAt: z.string(),
});

export type VisibleExternalLink = z.infer<typeof visibleExternalLink>;

export const externalLinkListOutput = z.object({
	links: z.array(visibleExternalLink),
	hidden: z.number().int().nonnegative(),
	unavailable: z.number().int().nonnegative(),
});

export type ExternalLinkList = z.infer<typeof externalLinkListOutput>;

export const inferopsResolveAnswer = z.object({
	v: z.literal(1),
	descriptor: z.object({ label: z.string().min(1).max(200) }),
	href: webHref,
});

export const inferopsRemoveOutcome = z.enum([
	"removed",
	"gone",
	"absent",
	"other-instance",
]);

export const inferopsRemoveAnswer = z.object({
	removed: z.boolean(),
	backLink: z.enum(["written", "removed", "failed", "none"]),
	outcome: inferopsRemoveOutcome,
});
