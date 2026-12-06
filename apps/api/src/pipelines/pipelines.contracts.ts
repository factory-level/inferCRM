import { StageOutcome } from "@crm/db";
import { z } from "zod";

export const stageOutcome = z.enum(
	Object.values(StageOutcome) as [StageOutcome, ...StageOutcome[]],
);

export const stageOutput = z.object({
	id: z.string(),
	name: z.string(),
	outcome: stageOutcome,
	pipelineId: z.string(),
	position: z.number().int(),
});

export type StageSummary = z.infer<typeof stageOutput>;

const pipelineStageOutput = stageOutput.extend({
	archivedAt: z.string().nullable(),
});

export const pipelineOutput = z.object({
	id: z.string(),
	name: z.string(),
	position: z.number().int(),
	archivedAt: z.string().nullable(),
	stages: z.array(pipelineStageOutput),
});

export type PipelineDetail = z.infer<typeof pipelineOutput>;

export const pipelineListInput = z.object({
	archived: z.boolean().default(false),
});

export const pipelineListOutput = z.array(pipelineOutput);

const name = z.string().trim().min(1, "A name is required.").max(80);

export const pipelineCreateInput = z.object({ name });

export type PipelineCreateInput = z.infer<typeof pipelineCreateInput>;

export const stageCreateInput = z.object({
	pipelineId: z.string().min(1),
	name,
	outcome: stageOutcome.default(StageOutcome.OPEN),
});

export type StageCreateInput = z.infer<typeof stageCreateInput>;

export const stageRenameInput = z.object({ id: z.string().min(1), name });

export type StageRenameInput = z.infer<typeof stageRenameInput>;

export const stageReorderInput = z.object({
	pipelineId: z.string().min(1),
	stageIds: z.array(z.string().min(1)).min(1),
});

export type StageReorderInput = z.infer<typeof stageReorderInput>;

export const stageIdInput = z.object({ id: z.string().min(1) });
