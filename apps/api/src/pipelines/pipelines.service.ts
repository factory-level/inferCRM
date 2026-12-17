import { type Db, type Prisma, StageOutcome } from "@crm/db";
import {
	BadRequestException,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import type {
	PipelineCreateInput,
	PipelineDetail,
	StageCreateInput,
	StageRenameInput,
	StageReorderInput,
	StageSummary,
} from "./pipelines.contracts";

const STAGE_COLUMNS = {
	id: true,
	name: true,
	outcome: true,
	pipelineId: true,
	position: true,
	archivedAt: true,
} as const;

type StageRow = Prisma.PipelineStageGetPayload<{
	select: typeof STAGE_COLUMNS;
}>;

@Injectable()
export class PipelinesService {
	private readonly logger = new Logger(PipelinesService.name);

	constructor(@InjectDatabase() private readonly db: Db) {}

	async list(archived: boolean): Promise<PipelineDetail[]> {
		const rows = await this.db.pipeline.findMany({
			where: archived ? {} : { archivedAt: null },
			orderBy: [{ position: "asc" }, { createdAt: "asc" }],
			select: {
				id: true,
				name: true,
				position: true,
				archivedAt: true,
				stages: {
					where: archived ? {} : { archivedAt: null },
					orderBy: [{ position: "asc" }, { createdAt: "asc" }],
					select: STAGE_COLUMNS,
				},
			},
		});

		return rows.map((row) => ({
			...row,
			archivedAt: row.archivedAt?.toISOString() ?? null,
			stages: row.stages.map(serializeStage),
		}));
	}

	async createPipeline(input: PipelineCreateInput): Promise<PipelineDetail> {
		const created = await this.db.$transaction(async (tx) => {
			const last = await tx.pipeline.aggregate({ _max: { position: true } });
			return tx.pipeline.create({
				data: {
					name: input.name,
					position: (last._max.position ?? -1) + 1,
					stages: {
						create: [
							{ name: "New", position: 0, outcome: StageOutcome.OPEN },
							{ name: "Won", position: 1, outcome: StageOutcome.WON },
							{ name: "Lost", position: 2, outcome: StageOutcome.LOST },
						],
					},
				},
				select: {
					id: true,
					name: true,
					position: true,
					archivedAt: true,
					stages: { orderBy: { position: "asc" }, select: STAGE_COLUMNS },
				},
			});
		});

		this.logger.log({ message: "Pipeline created", pipelineId: created.id });

		return {
			...created,
			archivedAt: null,
			stages: created.stages.map(serializeStage),
		};
	}

	async createStage(input: StageCreateInput): Promise<StageSummary> {
		const stage = await this.db.$transaction(async (tx) => {
			const pipeline = await tx.pipeline.findUnique({
				where: { id: input.pipelineId },
				select: { id: true, archivedAt: true },
			});
			if (!pipeline || pipeline.archivedAt) {
				throw new NotFoundException(`No pipeline with id ${input.pipelineId}.`);
			}
			const last = await tx.pipelineStage.aggregate({
				where: { pipelineId: input.pipelineId },
				_max: { position: true },
			});
			return tx.pipelineStage.create({
				data: {
					pipelineId: input.pipelineId,
					name: input.name,
					outcome: input.outcome,
					position: (last._max.position ?? -1) + 1,
				},
				select: STAGE_COLUMNS,
			});
		});

		return serializeStage(stage);
	}

	async renameStage(input: StageRenameInput): Promise<StageSummary> {
		await this.requireStage(input.id);
		const stage = await this.db.pipelineStage.update({
			where: { id: input.id },
			data: { name: input.name },
			select: STAGE_COLUMNS,
		});
		return serializeStage(stage);
	}

	async reorderStages(input: StageReorderInput): Promise<StageSummary[]> {
		const stages = await this.db.$transaction(async (tx) => {
			const current = await tx.pipelineStage.findMany({
				where: { pipelineId: input.pipelineId },
				select: { id: true },
			});
			const known = new Set(current.map((stage) => stage.id));
			const given = new Set(input.stageIds);
			if (
				given.size !== input.stageIds.length ||
				given.size !== known.size ||
				input.stageIds.some((id) => !known.has(id))
			) {
				throw new BadRequestException(
					"Give every stage of the pipeline exactly once.",
				);
			}
			for (const [position, id] of input.stageIds.entries()) {
				await tx.pipelineStage.update({ where: { id }, data: { position } });
			}
			return tx.pipelineStage.findMany({
				where: { pipelineId: input.pipelineId },
				orderBy: { position: "asc" },
				select: STAGE_COLUMNS,
			});
		});

		return stages.map(serializeStage);
	}

	async archiveStage(id: string): Promise<StageSummary> {
		const stage = await this.db.$transaction(async (tx) => {
			const target = await tx.pipelineStage.findUnique({
				where: { id },
				select: { pipelineId: true, outcome: true, archivedAt: true },
			});
			if (!target) throw new NotFoundException(`No stage with id ${id}.`);
			if (target.outcome === StageOutcome.OPEN && !target.archivedAt) {
				const otherOpen = await tx.pipelineStage.count({
					where: {
						pipelineId: target.pipelineId,
						outcome: StageOutcome.OPEN,
						archivedAt: null,
						id: { not: id },
					},
				});
				if (otherOpen === 0) {
					throw new BadRequestException(
						"A pipeline needs at least one open stage.",
					);
				}
			}
			return tx.pipelineStage.update({
				where: { id },
				data: { archivedAt: target.archivedAt ?? new Date() },
				select: STAGE_COLUMNS,
			});
		});

		return serializeStage(stage);
	}

	private async requireStage(id: string): Promise<void> {
		const found = await this.db.pipelineStage.count({ where: { id } });
		if (found === 0) throw new NotFoundException(`No stage with id ${id}.`);
	}
}

function serializeStage(stage: StageRow) {
	return { ...stage, archivedAt: stage.archivedAt?.toISOString() ?? null };
}
