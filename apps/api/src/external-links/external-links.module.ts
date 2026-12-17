import { Module } from "@nestjs/common";
import { TrpcModule } from "../trpc/trpc.module";
import { ExternalLinksRouter } from "./external-links.router";
import { ExternalLinksService } from "./external-links.service";
import { INFEROPS_CLIENT, inferopsClient } from "./inferops-client";

@Module({
	imports: [TrpcModule],
	providers: [
		ExternalLinksService,
		ExternalLinksRouter,
		{ provide: INFEROPS_CLIENT, useValue: inferopsClient },
	],
})
export class ExternalLinksModule {}
