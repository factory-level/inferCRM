import { Inject } from "@nestjs/common";
import {
	Ctx,
	Input,
	Mutation,
	Query,
	Router,
	UseMiddlewares,
} from "nestjs-trpc";
import type { z } from "zod";
import type { AuthedTrpcContext } from "../trpc/context.types";
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware";
import { restMeta } from "../trpc/openapi";
import {
	externalLinkCreateInput,
	externalLinkCreateOutput,
	externalLinkListInput,
	externalLinkListOutput,
	externalLinkReferenceInput,
	externalLinkRemoveOutput,
	externalLinkResolveOutput,
} from "./external-links.contracts";
import { ExternalLinksService } from "./external-links.service";
import type { InferopsCaller } from "./inferops-client";

function callerOf(ctx: AuthedTrpcContext): InferopsCaller {
	return { sessionId: ctx.session?.session.id ?? "", userId: ctx.user.id };
}

@Router({ alias: "externalLinks" })
@UseMiddlewares(AuthMiddleware)
export class ExternalLinksRouter {
	constructor(
		@Inject(ExternalLinksService) private readonly links: ExternalLinksService,
	) {}

	@Mutation({
		input: externalLinkCreateInput,
		output: externalLinkCreateOutput,
		meta: restMeta("POST", "/external-links", ["External Links"]),
	})
	async create(
		@Ctx() ctx: AuthedTrpcContext,
		@Input() input: z.infer<typeof externalLinkCreateInput>,
	) {
		return this.links.create(callerOf(ctx), input);
	}

	@Mutation({
		input: externalLinkReferenceInput,
		output: externalLinkRemoveOutput,
		meta: restMeta("POST", "/external-links/{referenceId}/remove", [
			"External Links",
		]),
	})
	async removeReference(
		@Ctx() ctx: AuthedTrpcContext,
		@Input("referenceId") referenceId: string,
	) {
		return this.links.removeReference(callerOf(ctx), referenceId);
	}

	@Query({
		input: externalLinkListInput,
		output: externalLinkListOutput,
	})
	async list(@Input() input: z.infer<typeof externalLinkListInput>) {
		return this.links.list(input);
	}

	@Query({
		input: externalLinkReferenceInput,
		output: externalLinkResolveOutput,
	})
	async resolve(
		@Ctx() ctx: AuthedTrpcContext,
		@Input("referenceId") referenceId: string,
	) {
		return this.links.resolve(callerOf(ctx), referenceId);
	}

	@Mutation({
		input: externalLinkReferenceInput,
		output: externalLinkRemoveOutput,
	})
	async remove(
		@Ctx() ctx: AuthedTrpcContext,
		@Input("referenceId") referenceId: string,
	) {
		return this.links.remove(callerOf(ctx), referenceId);
	}
}
