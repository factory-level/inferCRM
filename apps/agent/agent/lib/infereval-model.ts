import {
	type EveStepReference,
	parseEveStepReference,
} from "@crm/validation/eve-stream";
import type { ModelObservation } from "@inferlab/infereval-capture";
import { gateway, type LanguageModel, wrapLanguageModel } from "ai";
import {
	type InferevalSessionContext,
	inferevalBinding,
	turnRun,
} from "./infereval";

type WrappableModel = Parameters<typeof wrapLanguageModel>[0]["model"];
type Middleware = Parameters<typeof wrapLanguageModel>[0]["middleware"];
type Middlewares = Extract<Middleware, readonly unknown[]>[number];
type WrapGenerate = NonNullable<Middlewares["wrapGenerate"]>;
type CallOptions = Parameters<WrapGenerate>[0]["params"];
type GenerateResult = Awaited<ReturnType<WrapGenerate>>;
type Usage = GenerateResult["usage"];

function flatUsage(usage: Usage | undefined) {
	if (!usage) return undefined;
	return {
		inputTokens: usage.inputTokens.total,
		outputTokens: usage.outputTokens.total,
		cacheReadTokens: usage.inputTokens.cacheRead,
		cacheWriteTokens: usage.inputTokens.cacheWrite,
	};
}

function offeredTools(params: CallOptions) {
	return (params.tools ?? []).map((tool) =>
		tool.type === "function"
			? {
					name: tool.name,
					description: tool.description,
					input_schema: tool.inputSchema,
				}
			: { name: tool.name },
	);
}

async function begin(
	ctx: InferevalSessionContext,
	step: EveStepReference,
	params: CallOptions,
	mode: "generate" | "stream",
): Promise<ModelObservation | null> {
	try {
		const run = await turnRun(ctx, step.turnId, "observed")?.run;
		if (!run?.recording) return null;
		run.catalog(offeredTools(params), { key: `catalog:${step.stepIndex}` });
		return run.model(
			"agent-step",
			{
				step_index: step.stepIndex,
				call_mode: mode,
				prompt: params.prompt,
				tool_choice: params.toolChoice,
			},
			{ key: `model:${step.stepIndex}` },
		);
	} catch {
		return null;
	}
}

function observedMiddleware(
	ctx: InferevalSessionContext,
	step: EveStepReference,
): Middlewares {
	return {
		async wrapGenerate({ doGenerate, params }) {
			const observation = await begin(ctx, step, params, "generate");
			try {
				const result = await doGenerate();
				observation?.completed({
					output: result.content,
					usage: flatUsage(result.usage),
					finish_reason: result.finishReason.unified,
				});
				return result;
			} catch (error) {
				observation?.failed(error);
				throw error;
			}
		},

		async wrapStream({ doStream, params }) {
			const observation = await begin(ctx, step, params, "stream");
			let result: Awaited<ReturnType<typeof doStream>>;
			try {
				result = await doStream();
			} catch (error) {
				observation?.failed(error);
				throw error;
			}
			if (!observation) return result;
			const calls: unknown[] = [];
			let text = "";
			let settled = false;
			const settle = (record: () => void) => {
				if (settled) return;
				settled = true;
				record();
			};
			return {
				...result,
				stream: result.stream.pipeThrough(
					new TransformStream({
						transform(part, controller) {
							if (part.type === "text-delta") text += part.delta;
							if (part.type === "tool-call") calls.push(part);
							if (part.type === "error") {
								settle(() => observation.failed(part.error));
							}
							if (part.type === "finish") {
								settle(() =>
									observation.completed({
										output: [
											...(text ? [{ type: "text", text }] : []),
											...calls,
										],
										usage: flatUsage(part.usage),
										finish_reason: part.finishReason.unified,
									}),
								);
							}
							controller.enqueue(part);
						},
						flush() {
							settle(() =>
								observation.failed(new Error("The model stream ended early.")),
							);
						},
					}),
				),
			};
		},
	};
}

export function inferevalModelCapture(): boolean {
	return inferevalBinding() !== null;
}

export function observedModel(
	model: WrappableModel,
	ctx: InferevalSessionContext,
	step: EveStepReference,
): WrappableModel {
	return wrapLanguageModel({
		model,
		middleware: observedMiddleware(ctx, step),
	});
}

type ModelChoice = {
	model: WrappableModel;
	modelContextWindowTokens: number;
};

type SelectedModel = {
	model: LanguageModel;
	modelContextWindowTokens: number;
};

export function gatewayChoice(selection: {
	model: string;
	modelContextWindowTokens: number;
}): ModelChoice {
	return { ...selection, model: gateway(selection.model) };
}

export function observedStep<C extends InferevalSessionContext>(
	choose: (ctx: C) => Promise<ModelChoice>,
) {
	return async <E>(event: E, ctx: C): Promise<SelectedModel> => {
		const choice = await choose(ctx);
		const step = parseEveStepReference(event);
		if (!step) return choice;
		return { ...choice, model: observedModel(choice.model, ctx, step) };
	};
}
