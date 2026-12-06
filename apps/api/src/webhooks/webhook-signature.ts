import { createHmac } from "node:crypto";
import { WEBHOOKS } from "./webhooks-config";

export function signWebhook(
	secret: string,
	timestamp: number,
	rawBody: string,
): string {
	const digest = createHmac("sha256", secret)
		.update(`${timestamp}.${rawBody}`)
		.digest("hex");
	return `${WEBHOOKS.signature.version}=${digest}`;
}
