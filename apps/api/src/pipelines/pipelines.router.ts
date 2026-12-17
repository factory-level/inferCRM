import { Inject } from "@nestjs/common";
import { Input, Mutation, Query, Router, UseMiddlewares } from "nestjs-trpc";
import { z } from "zod";
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware";
import { restMeta } from "../trpc/openapi";
import {
	pipelineCreateInput,
	pipelineListInput,
	pipelineListOutput,
	pipelineOutput,
	stageCreateInput,
	stageIdInput,
	stageOutput,
	stageRenameInput,
	stageReorderInput,
} from "./pipelines.contracts";
import { PipelinesService } from "./pipelines.service";

@Router({ alias: "pipelines" })
@UseMiddlewares(AuthMiddleware)
export class PipelinesRouter {
	constructor(
		@Inject(PipelinesService) private readonly pipelines: PipelinesService,
	) {}

	@Query({
		input: pipelineListInput,
		output: pipelineListOutput,
		meta: restMeta("GET", "/pipelines", ["Pipelines"]),
	})
	async list(@Input() input: z.infer<typeof pipelineListInput>) {
		return this.pipelines.list(input.archived);
	}

	@Mutation({
		input: pipelineCreateInput,
		output: pipelineOutput,
		meta: restMeta("POST", "/pipelines", ["Pipelines"]),
	})
	async create(@Input() input: z.infer<typeof pipelineCreateInput>) {
		return this.pipelines.createPipeline(input);
	}

	@Mutation({
		input: stageCreateInput,
		output: stageOutput,
		meta: restMeta("POST", "/pipelines/{pipelineId}/stages", ["Pipelines"]),
	})
	async createStage(@Input() input: z.infer<typeof stageCreateInput>) {
		return this.pipelines.createStage(input);
	}

	@Mutation({
		input: stageRenameInput,
		output: stageOutput,
		meta: restMeta("PATCH", "/pipelines/stages/{id}", ["Pipelines"]),
	})
	async renameStage(@Input() input: z.infer<typeof stageRenameInput>) {
		return this.pipelines.renameStage(input);
	}

	@Mutation({
		input: stageReorderInput,
		output: z.array(stageOutput),
		meta: restMeta("PUT", "/pipelines/{pipelineId}/stages/order", [
			"Pipelines",
		]),
	})
	async reorderStages(@Input() input: z.infer<typeof stageReorderInput>) {
		return this.pipelines.reorderStages(input);
	}

	@Mutation({
		input: stageIdInput,
		output: stageOutput,
		meta: restMeta("POST", "/pipelines/stages/{id}/archive", ["Pipelines"]),
	})
	async archiveStage(@Input("id") id: string) {
		return this.pipelines.archiveStage(id);
	}
}
