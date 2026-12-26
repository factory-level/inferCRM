"use client";

import Checkmark from "@carbon/icons-react/es/Checkmark";
import Copy from "@carbon/icons-react/es/Copy";
import { Button } from "@crm/ui/components/button";
import { Textarea } from "@crm/ui/components/textarea";
import { useState } from "react";
import { type CtaLocation, captureLanding } from "./analytics";

const SETUP_PROMPT =
	"Set up trycompai/crm — install the dependencies, start Postgres, create my .env, and tell me which keys I still need.";

/**
 * The page's leading action: hand the whole setup to a coding agent. It stands
 * where a "Get started" would, because on a repo you fork rather than sign up
 * for, taking the prompt is what getting started means.
 */
export function SetupPromptButton({ location }: { location: CtaLocation }) {
	const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
	const copied = status === "copied";
	const Icon = copied ? Checkmark : Copy;

	async function copy() {
		if (copied) return;
		try {
			await navigator.clipboard.writeText(SETUP_PROMPT);
		} catch {
			setStatus("manual");
			return;
		}
		captureLanding("setup_prompt_copied", location);
		setStatus("copied");
		setTimeout(() => setStatus("idle"), 2000);
	}

	return (
		<>
			<Button size="xl" onClick={copy}>
				<Icon data-icon="inline-start" className="size-4" />
				<span aria-live="polite">
					{copied ? "Copied to clipboard" : "Copy the setup prompt"}
				</span>
			</Button>
			{status === "manual" && (
				<div className="flex w-full flex-col gap-2 text-sm">
					<span id={`setup-message-${location}`} role="status">
						Clipboard access failed. Copy this prompt manually.
					</span>
					<label htmlFor={`setup-prompt-${location}`}>Setup prompt</label>
					<Textarea
						id={`setup-prompt-${location}`}
						aria-describedby={`setup-message-${location}`}
						readOnly
						value={SETUP_PROMPT}
						onFocus={(event) => event.currentTarget.select()}
					/>
				</div>
			)}
		</>
	);
}
