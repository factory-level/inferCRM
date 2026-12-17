import { Module } from "@nestjs/common";
import { WebhookOutboxService } from "./webhook-outbox.service";
import { WebhooksController } from "./webhooks.controller";

@Module({
	providers: [WebhookOutboxService],
	controllers: [WebhooksController],
	exports: [WebhookOutboxService],
})
export class WebhooksModule {}
