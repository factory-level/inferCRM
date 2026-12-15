import * as z from "zod";
import { PRODUCER } from "./producer-config";

const commit = z.string().regex(/^[0-9a-f]{40}$/);
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const migrationId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/);
const major = z.number().int().positive();
const range = z.strictObject({ min: major, max: major });

const approvedManifest = z.strictObject({
	v: z.literal(1),
	product: z.literal(PRODUCER.component),
	version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
	source: z.strictObject({
		repo: z.enum(PRODUCER.legacyRepositories),
		commit,
		tree: commit,
	}),
	artifact: z.strictObject({
		format: z.literal("git-archive-tar"),
		digest,
		bytes: z.number().int().positive(),
	}),
	schema: z.strictObject({
		migrations: z.array(migrationId),
		migrationDigests: z.record(migrationId, hex),
		head: migrationId.nullable(),
		appCompatibleFrom: z.string().nullable(),
		irreversible: z.boolean(),
	}),
	compatibility: z.strictObject({
		contractsMajor: major,
		apiMajor: major,
		callbackMajor: major,
		addressMajor: major,
		opsApi: range,
	}),
	requiredConfig: z.array(z.string().min(1)),
	provenance: z.strictObject({
		method: z.literal("rebuild-from-commit"),
		note: z.literal("digest = sha256(git archive --format=tar <commit>)"),
	}),
});

export type ApprovedManifest = z.infer<typeof approvedManifest>;

export const migration = z.strictObject({ id: migrationId, digest });

export type Migration = z.infer<typeof migration>;

const producerTemplate = z.strictObject({
	schemaVersion: z.literal(1),
	kind: z.literal("producer-artifact"),
	component: z.literal(PRODUCER.component),
	scope: z.literal(PRODUCER.scope),
	compatibility: z.strictObject({
		apiMajor: major,
		requires: z.strictObject({ inferlab: range }),
	}),
	migrations: z.strictObject({
		setDigest: digest,
		mode: z.literal(PRODUCER.migrations.mode),
		previousReadersCompatible: z.literal(true),
		order: z.array(migration),
		after: z.array(z.enum(["inferlab"])),
	}),
	previousRelease: digest.nullable(),
});

export type ProducerTemplate = z.infer<typeof producerTemplate>;

function parseWith<T>(schema: z.ZodType<T>, label: string, text: string): T {
	const result = schema.safeParse(JSON.parse(text));
	if (!result.success) {
		throw new Error(`${label} is malformed: ${z.prettifyError(result.error)}`);
	}
	return result.data;
}

export function parseApprovedManifest(text: string): ApprovedManifest {
	return parseWith(approvedManifest, "The approved release manifest", text);
}

export function parseProducerTemplate(text: string): ProducerTemplate {
	return parseWith(producerTemplate, "The producer descriptor template", text);
}
