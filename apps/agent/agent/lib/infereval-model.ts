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
import {
	cacheWriteHourTokens,
	stepAnswered,
	stepReceipt,
} from "./infereval-price";

type WrappableModel = Parameters<typeof wrapLanguageModel>[0]["model"];
type Middleware = Parameters<typeof wrapLanguageModel>[0]["middleware"];
type Middlewares = Extract<Middleware, readonly unknown[]>[number];
type WrapGenerate = NonNullable<Middlewares["wrapGenerate"]>;
type CallOptions = Parameters<WrapGenerate>[0]["params"];
type GenerateResult = Awaited<ReturnType<WrapGenerate>>;
type Usage = GenerateResult["usage"];
type Metadata = GenerateResult["providerMetadata"];
type ModelIdentity = { provider: string; modelId: string };

function flatUsage(usage: Usage | undefined) {
	if (!usage) return undefined;
	return {
		inputTokens: usage.inputTokens.total,
		outputTokens: usage.outputTokens.total,
		cacheReadTokens: usage.inputTokens.cacheRead,
		cacheWriteTokens: usage.inputTokens.cacheWrite,
		cacheWrite1hTokens: cacheWriteHourTokens(usage.raw),
	};
}

function completion(
	model: ModelIdentity,
	settled: {
		output: unknown[];
		usage: Usage | undefined;
		finishReason: string;
		responseModelId: string | undefined;
		metadata: Metadata;
	},
) {
	return {
		output: settled.output,
		usage: flatUsage(settled.usage),
		finish_reason: settled.finishReason,
		answered: stepAnswered(model, settled.responseModelId, settled.metadata),
		price: stepReceipt(model.provider, settled.metadata),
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
	model: ModelIdentity,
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
			{
				key: `model:${step.stepIndex}`,
				requested: { provider: model.provider, model: model.modelId },
			},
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
		async wrapGenerate({ doGenerate, params, model }) {
			const observation = await begin(ctx, step, params, "generate", model);
			try {
				const result = await doGenerate();
				observation?.completed(
					completion(model, {
						output: result.content,
						usage: result.usage,
						finishReason: result.finishReason.unified,
						responseModelId: result.response?.modelId,
						metadata: result.providerMetadata,
					}),
				);
				return result;
			} catch (error) {
				observation?.failed(error);
				throw error;
			}
		},

		async wrapStream({ doStream, params, model }) {
			const observation = await begin(ctx, step, params, "stream", model);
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
			let responseModelId: string | undefined;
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
							if (part.type === "response-metadata") {
								responseModelId = part.modelId ?? responseModelId;
							}
							if (part.type === "tool-call") calls.push(part);
							if (part.type === "error") {
								settle(() => observation.failed(part.error));
							}
							if (part.type === "finish") {
								settle(() =>
									observation.completed(
										completion(model, {
											output: [
												...(text ? [{ type: "text", text }] : []),
												...calls,
											],
											usage: part.usage,
											finishReason: part.finishReason.unified,
											responseModelId,
											metadata: part.providerMetadata,
										}),
									),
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
