import {
	hasSubscriptionModel,
	subscriptionSelection,
} from "./lib/subscription-model";
import "@crm/env/load";

import { onTelemetryProblem, syncVersion } from "@crm/telemetry";
import { defineAgent, defineDynamic } from "eve";
import { logCapabilities } from "./lib/capabilities";
import {
	gatewayChoice,
	inferevalModelCapture,
	observedStep,
} from "./lib/infereval-model";
import { selectedModel } from "./lib/model";

void logCapabilities();

onTelemetryProblem((message) => console.debug(`[telemetry] ${message}`));

void syncVersion();

export default defineAgent({
	model: defineDynamic({
		events: inferevalModelCapture()
			? {
					"step.started": observedStep(async () =>
						hasSubscriptionModel()
							? subscriptionSelection((await selectedModel()).model)
							: gatewayChoice(await selectedModel()),
					),
				}
			: hasSubscriptionModel()
				? {
						"step.started": async () =>
							subscriptionSelection((await selectedModel()).model),
					}
				: { "session.started": () => selectedModel() },
	}),
	limits: {
		maxInputTokensPerSession: 500_000,
		maxOutputTokensPerSession: 50_000,
		sessionTimeoutMs: 30 * 24 * 60 * 60 * 1000,
	},
});
