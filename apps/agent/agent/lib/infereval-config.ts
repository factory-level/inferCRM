import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { z } from "zod";

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const KIB = 1_024;
const MIB = 1_024 * KIB;

export const INFEREVAL = {
	app: "infercrm",
	runtime: "eve",
	configVariable: "CRM_INFEREVAL_CONFIG",
	spool: {
		retentionHours: 24,
		maxEvents: 1_000,
		maxBytes: 10 * MIB,
		maxEventBytes: 64 * KIB,
		maxQueue: 64,
		writerWaitMs: SECOND_MS,
		writerBatchEvents: 32,
	},
	registry: {
		maxOpenRuns: 512,
		maxParentClaims: 512,
	},
	principal: {
		cacheMs: 5 * MINUTE_MS,
		maxCached: 512,
	},
	flushMs: SECOND_MS,
} as const;

export const inferevalCaptureConfig = z
	.object({
		enabled: z.boolean(),
		revision: z.string().trim().min(1).max(120),
		mode: z.enum(["metadata", "filtered"]),
		directory: z
			.string()
			.refine(isAbsolute, "directory must be an absolute path"),
		retentionHours: z
			.number()
			.int()
			.positive()
			.default(INFEREVAL.spool.retentionHours),
		maxEvents: z.number().int().positive().default(INFEREVAL.spool.maxEvents),
		maxBytes: z.number().int().positive().default(INFEREVAL.spool.maxBytes),
		maxEventBytes: z
			.number()
			.int()
			.positive()
			.default(INFEREVAL.spool.maxEventBytes),
		maxQueue: z.number().int().positive().default(INFEREVAL.spool.maxQueue),
		writerWaitMs: z
			.number()
			.int()
			.positive()
			.default(INFEREVAL.spool.writerWaitMs),
		writerBatchEvents: z
			.number()
			.int()
			.positive()
			.default(INFEREVAL.spool.writerBatchEvents),
	})
	.strict();

export type InferevalCaptureConfig = z.infer<typeof inferevalCaptureConfig>;

export type InferevalInstance = {
	companyId: string;
	spaceId?: string;
};

export type InferevalSettings =
	| {
			on: true;
			config: InferevalCaptureConfig;
			instance: InferevalInstance;
	  }
	| { on: false; reason: string };

const optionalText = z.string().trim().min(1).optional().catch(undefined);

export function readInferevalSettings(
	env: Readonly<Record<string, string | undefined>> = process.env,
): InferevalSettings {
	const path = optionalText.parse(env[INFEREVAL.configVariable]);
	if (!path) return { on: false, reason: "unset" };

	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		return {
			on: false,
			reason: `unreadable: ${error instanceof Error ? error.message : String(error)}`,
		};
	}

	const parsed = inferevalCaptureConfig.safeParse(raw);
	if (!parsed.success) {
		return {
			on: false,
			reason: `invalid: ${z.prettifyError(parsed.error)}`,
		};
	}
	if (!parsed.data.enabled) return { on: false, reason: "disabled" };

	const companyId = optionalText.parse(env.INFERLAB_TENANT_ID);
	if (!companyId) return { on: false, reason: "no INFERLAB_TENANT_ID" };

	return {
		on: true,
		config: parsed.data,
		instance: {
			companyId,
			spaceId: optionalText.parse(env.INFEROPS_SPACE_ID),
		},
	};
}
