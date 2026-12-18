import {
	type Capture,
	type CaptureRun,
	type CaptureScope,
	createCapture,
	type ModelCompletion,
	staticPolicy,
} from "@inferlab/infereval-capture";
import { createSpoolCollector } from "@inferlab/infereval-capture/node";
import type { OperationalParent } from "@inferlab/infereval-capture/shared";
import { z } from "zod";
import {
	INFEREVAL,
	type InferevalInstance,
	readInferevalSettings,
} from "./infereval-config";

type Attributes = Readonly<Record<string, string | readonly string[]>>;

type Principal = {
	readonly attributes: Attributes;
	readonly principalId?: string;
	readonly principalType?: string;
};

export type InferevalSessionContext = {
	readonly session: {
		readonly id: string;
		readonly parent?: { readonly callId: string; readonly sessionId: string };
		readonly auth: {
			readonly current: Principal | null;
			readonly initiator: Principal | null;
		};
	};
};

export type InferevalBinding = {
	capture: Capture;
	instance: InferevalInstance;
	principalOf: (crmUserId: string) => Promise<string | null>;
};

export type OpenRun = {
	run: Promise<CaptureRun>;
	sessionId: string;
	inputs: Map<string, { callId: string; kind: string }>;
	settled: Set<string>;
};

type InferevalState = {
	booted: boolean;
	binding: InferevalBinding | null;
	runs: Map<string, OpenRun>;
	latestBySession: Map<string, string>;
	parents: Map<string, OperationalParent>;
};

const STATE_KEY = Symbol.for("crm.infereval.state");

function state(): InferevalState {
	const holder = globalThis as { [STATE_KEY]?: InferevalState };
	holder[STATE_KEY] ??= {
		booted: false,
		binding: null,
		runs: new Map(),
		latestBySession: new Map(),
		parents: new Map(),
	};
	return holder[STATE_KEY];
}

const attributeText = z.string().trim().min(1).nullable().catch(null);

function attributeOf(ctx: InferevalSessionContext, key: string): string | null {
	return (
		attributeText.parse(ctx.session.auth.current?.attributes[key]) ??
		attributeText.parse(ctx.session.auth.initiator?.attributes[key])
	);
}

export function bootInfereval(): boolean {
	const current = state();
	if (current.booted) return current.binding !== null;
	current.booted = true;

	const settings = readInferevalSettings();
	if (!settings.on) {
		if (settings.reason !== "unset") {
			console.error(`[infereval] capture is off: ${settings.reason}`);
		}
		return false;
	}

	const { config, instance } = settings;
	try {
		const collector = createSpoolCollector({
			enabled: true,
			directory: config.directory,
			payload: config.mode,
			retention_hours: config.retentionHours,
			max_events: config.maxEvents,
			max_bytes: config.maxBytes,
			max_event_bytes: config.maxEventBytes,
			max_queue: config.maxQueue,
			writer_wait_ms: config.writerWaitMs,
			writer_batch_events: config.writerBatchEvents,
			revision: config.revision,
			scopes: [
				{
					app: INFEREVAL.app,
					company_id: instance.companyId,
					space_id: instance.spaceId,
				},
			],
		});
		current.binding = {
			capture: createCapture({
				app: INFEREVAL.app,
				runtime: INFEREVAL.runtime,
				collector,
				policy: staticPolicy({
					revision: config.revision,
					apps: { [INFEREVAL.app]: config.mode },
				}),
			}),
			instance,
			principalOf: inferopsPrincipal,
		};
		return true;
	} catch (error) {
		console.error(
			`[infereval] capture is off: ${error instanceof Error ? error.message : String(error)}`,
		);
		current.binding = null;
		return false;
	}
}

export function installInfereval(binding: InferevalBinding | null): void {
	const current = state();
	current.booted = true;
	current.binding = binding;
	current.runs.clear();
	current.latestBySession.clear();
	current.parents.clear();
}

export function inferevalBinding(): InferevalBinding | null {
	bootInfereval();
	return state().binding;
}

export async function flushInfereval(): Promise<void> {
	await state().binding?.capture.flush(INFEREVAL.flushMs);
}

const principalCache = new Map<string, { id: string | null; at: number }>();

async function inferopsPrincipal(crmUserId: string): Promise<string | null> {
	const cached = principalCache.get(crmUserId);
	if (cached && Date.now() - cached.at < INFEREVAL.principal.cacheMs) {
		return cached.id;
	}
	const { db } = await import("@crm/db");
	const account = await db.account.findFirst({
		where: { userId: crmUserId, providerId: "inferops" },
		select: { accountId: true },
	});
	const separator = account?.accountId.lastIndexOf("|") ?? -1;
	const id =
		account && separator > 0 ? account.accountId.slice(separator + 1) : null;
	if (principalCache.size >= INFEREVAL.principal.maxCached) {
		principalCache.clear();
	}
	principalCache.set(crmUserId, { id: id || null, at: Date.now() });
	return id || null;
}

type NativeIdentity = {
	session_id?: string;
	turn_id?: string;
	principal_type?: string;
	principal_id?: string;
	parent_session_id?: string;
	parent_call_id?: string;
	agent_run_id?: string;
	conversation_id?: string;
	task_id?: string;
	task_attempt?: string;
	task_kind?: string;
};

type RunIdentity = {
	entrypoint: string;
	episodeId: string;
	native: NativeIdentity;
};

function nativeIds(identity: NativeIdentity) {
	return Object.fromEntries(
		Object.entries(identity).filter(
			(entry): entry is [string, string] => entry[1] !== undefined,
		),
	);
}

function identityOf(ctx: InferevalSessionContext, turnId: string): RunIdentity {
	const purpose = attributeOf(ctx, "purpose");
	const taskId = attributeOf(ctx, "taskId");
	const runId = attributeOf(ctx, "runId");
	const conversationId = attributeOf(ctx, "conversationId");
	const principal = ctx.session.auth.current ?? ctx.session.auth.initiator;
	const native: NativeIdentity = {
		session_id: ctx.session.id,
		turn_id: turnId,
		principal_type: principal?.principalType,
		principal_id: principal?.principalId,
		parent_session_id: ctx.session.parent?.sessionId,
		parent_call_id: ctx.session.parent?.callId,
	};

	if (purpose === "team-agent" && runId) {
		return {
			entrypoint: "crm.agent-run",
			episodeId: runId,
			native: { ...native, agent_run_id: runId },
		};
	}
	if (purpose === "builder" && conversationId) {
		return {
			entrypoint: "crm.builder",
			episodeId: conversationId,
			native: { ...native, conversation_id: conversationId },
		};
	}
	if (taskId) {
		return {
			entrypoint: "crm.task.research",
			episodeId: taskId,
			native: {
				...native,
				task_id: taskId,
				task_attempt: attributeOf(ctx, "taskAttempt") ?? undefined,
				task_kind: attributeOf(ctx, "taskKind") ?? undefined,
			},
		};
	}
	return {
		entrypoint: "crm.chat",
		episodeId: ctx.session.parent?.sessionId ?? ctx.session.id,
		native,
	};
}

function instanceScope(binding: InferevalBinding): CaptureScope {
	return {
		tenantId: binding.instance.companyId,
		spaceId: binding.instance.spaceId,
	};
}

async function scopeOf(
	binding: InferevalBinding,
	ctx: InferevalSessionContext,
): Promise<CaptureScope> {
	const principal = ctx.session.auth.current ?? ctx.session.auth.initiator;
	const central =
		principal?.principalType === "user" && principal.principalId
			? await binding.principalOf(principal.principalId).catch(() => null)
			: null;
	return {
		...instanceScope(binding),
		principal: central ? { id: central } : undefined,
	};
}

function runKey(sessionId: string, turnId: string): string {
	return `${sessionId}:${turnId}`;
}

function remember<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
	if (map.size >= limit) {
		const oldest = map.keys().next();
		if (!oldest.done) map.delete(oldest.value);
	}
	map.set(key, value);
}

export function turnRun(
	ctx: InferevalSessionContext,
	turnId: string,
	opening: "started" | "observed",
): OpenRun | null {
	const binding = inferevalBinding();
	if (!binding) return null;
	const current = state();
	const key = runKey(ctx.session.id, turnId);
	const existing = current.runs.get(key);
	if (existing) return existing;

	const identity = identityOf(ctx, turnId);
	const parent = ctx.session.parent
		? current.parents.get(ctx.session.parent.callId)
		: undefined;
	const run = (async () => {
		const scope = await scopeOf(binding, ctx);
		const source = await binding.capture.source(
			scope,
			identity.entrypoint,
			nativeIds(identity.native),
		);
		return binding.capture.session(source, {
			runId: key,
			episodeId: identity.episodeId,
			parent,
			resumed:
				opening === "observed"
					? { reason: "eve_turn_observed_without_start" }
					: undefined,
			missing: ["initial_world_state", "authorization_revision"],
		});
	})();
	const open: OpenRun = {
		run,
		sessionId: ctx.session.id,
		inputs: new Map(),
		settled: new Set(),
	};
	remember(current.runs, key, open, INFEREVAL.registry.maxOpenRuns);
	remember(
		current.latestBySession,
		ctx.session.id,
		key,
		INFEREVAL.registry.maxOpenRuns,
	);
	return open;
}

export function closeTurnRun(sessionId: string, turnId: string): void {
	const current = state();
	const key = runKey(sessionId, turnId);
	current.runs.delete(key);
	if (current.latestBySession.get(sessionId) === key) {
		current.latestBySession.delete(sessionId);
	}
}

export function rememberParent(callId: string, parent: OperationalParent) {
	remember(state().parents, callId, parent, INFEREVAL.registry.maxParentClaims);
}

export function activeSessionRun(sessionId: string): OpenRun | null {
	const current = state();
	const key = current.latestBySession.get(sessionId);
	return key ? (current.runs.get(key) ?? null) : null;
}

export async function withRun(
	open: OpenRun | null,
	record: (run: CaptureRun, open: OpenRun) => void,
): Promise<void> {
	if (!open) return;
	try {
		record(await open.run, open);
	} catch (error) {
		console.warn("[infereval] could not record an observation", {
			reason: error instanceof Error ? error.message : String(error),
		});
	}
}

export type NestedModelRequest = {
	provider: string;
	model?: string;
	system?: string;
	question?: string;
	prompt?: string;
	domains?: string[];
};

export type NestedModelCall<T> = {
	requested: { provider: string; model: string };
	invoke: () => Promise<T>;
	completion: (result: T) => ModelCompletion;
};

export async function observeNestedModel<T>(
	sessionId: string | undefined,
	operation: "structured-draft" | "chat",
	request: NestedModelRequest,
	call: NestedModelCall<T>,
): Promise<T> {
	const open = sessionId ? activeSessionRun(sessionId) : null;
	const run = open ? await open.run.catch(() => null) : null;
	if (!run?.recording) return call.invoke();
	const observation = run.model(operation, request, {
		requested: call.requested,
	});
	let result: T;
	try {
		result = await call.invoke();
	} catch (error) {
		observation.failed(error);
		throw error;
	}
	try {
		observation.completed(call.completion(result));
	} catch {
		observation.completed();
	}
	return result;
}

export async function observeDirectTask<T>(
	task: { id: string; kind: string; attempts: number; reason: string },
	work: () => Promise<T>,
): Promise<T> {
	const binding = inferevalBinding();
	if (!binding) return work();
	let run: CaptureRun | null = null;
	try {
		const source = await binding.capture.source(
			instanceScope(binding),
			"crm.task.direct",
			{
				task_id: task.id,
				task_kind: task.kind,
				task_attempt: String(task.attempts),
				principal_type: "runtime",
			},
		);
		run = binding.capture.session(source, {
			runId: `${task.id}:${task.attempts}`,
			episodeId: task.id,
			missing: ["initial_world_state", "authorization_revision"],
		});
		run.emit(
			"run.admitted",
			{ task_kind: task.kind, reason: task.reason, attempt: task.attempts },
			undefined,
			{ key: "admitted" },
		);
	} catch {
		run = null;
	}
	try {
		const result = await work();
		run?.terminal("completed");
		return result;
	} catch (error) {
		run?.terminal("failed", {
			error_type: error instanceof Error ? error.name : "unknown",
		});
		throw error;
	} finally {
		run?.seal();
	}
}
