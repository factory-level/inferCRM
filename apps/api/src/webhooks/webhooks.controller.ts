import { timingSafeEqual } from "node:crypto";
import {
	Controller,
	ForbiddenException,
	Get,
	Headers,
	Logger,
	Post,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
	ApiExcludeEndpoint,
	ApiForbiddenResponse,
	ApiHeader,
	ApiOkResponse,
	ApiOperation,
	ApiServiceUnavailableResponse,
	ApiTags,
} from "@nestjs/swagger";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import type { EnvironmentVariables } from "../config/env.validation";
import { WebhookOutboxService } from "./webhook-outbox.service";

@ApiTags("Internal — Cron")
@ApiHeader({
	name: "authorization",
	description: "`Bearer <CRON_SECRET>`",
	required: true,
})
@ApiForbiddenResponse({ description: "CRON_SECRET did not match." })
@ApiServiceUnavailableResponse({ description: "CRON_SECRET is not set." })
@Controller("internal/webhooks")
export class WebhooksController {
	private readonly logger = new Logger(WebhooksController.name);
	private readonly secret: string | undefined;

	constructor(
		private readonly outbox: WebhookOutboxService,
		config: ConfigService<EnvironmentVariables, true>,
	) {
		this.secret = config.get("CRON_SECRET", { infer: true });
	}

	@Get("deliver")
	@AllowAnonymous()
	@ApiOperation({
		summary: "Send the InferOps webhook deliveries that are due",
	})
	@ApiOkResponse({ description: "The run finished; counts by outcome." })
	async deliverViaGet(@Headers("authorization") authorization?: string) {
		return this.run(authorization);
	}

	@Post("deliver")
	@AllowAnonymous()
	@ApiExcludeEndpoint()
	async deliverViaPost(@Headers("authorization") authorization?: string) {
		return this.run(authorization);
	}

	private async run(authorization?: string) {
		if (!this.secret) {
			this.logger.error({
				message:
					"CRON_SECRET is not set — refusing to send webhook deliveries.",
			});
			throw new ServiceUnavailableException(
				"Webhook delivery is not configured.",
			);
		}
		const expected = Buffer.from(`Bearer ${this.secret}`);
		const given = Buffer.from(authorization ?? "");
		if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
			throw new ForbiddenException();
		}

		const result = await this.outbox.deliverDue();
		this.logger.log({ message: "Webhook deliveries sent", ...result });
		return { enabled: this.outbox.enabled, ...result };
	}
}
