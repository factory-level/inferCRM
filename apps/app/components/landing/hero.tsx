import { RecordExample } from "./record-example";
import { SetupPromptButton } from "./setup-prompt-button";

export function Hero() {
	return (
		<div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-5 py-10 sm:px-6 sm:py-16 lg:grid-cols-2 lg:gap-16 lg:py-24">
			<div className="flex min-w-0 flex-col items-start gap-5">
				<h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-6xl lg:text-[64px]/[1.04]">
					A CRM that turns email into{" "}
					<span className="text-accent-foreground">follow-ups.</span>
				</h1>
				<p className="max-w-md text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
					InferCRM creates contacts from your inbox, researches their companies
					and schedules the next step for your team.
				</p>
				<a
					href="#setup"
					className="py-2 text-sm font-medium text-accent-foreground underline underline-offset-4 lg:hidden"
				>
					Set up InferCRM locally
				</a>
				<div className="hidden w-full max-w-sm flex-col items-start gap-3 pt-3 lg:flex">
					<SetupPromptButton location="hero" />
					<p className="text-sm text-muted-foreground">
						Paste into your coding agent to start local setup.
					</p>
				</div>
			</div>
			<RecordExample />
		</div>
	);
}
