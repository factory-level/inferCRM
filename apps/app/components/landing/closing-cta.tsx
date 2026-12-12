import { GitHubStarButton } from "./github-star-button";
import { SetupPromptButton } from "./setup-prompt-button";

export function ClosingCta() {
	return (
		<section
			id="setup"
			className="relative flex w-full shrink-0 flex-col items-center gap-8 px-6 py-10"
		>
			<div className="relative flex w-[970px] max-w-full shrink-0 flex-col items-center justify-center gap-7 bg-background py-12 md:py-20 md:px-12">
				<h2 className="text-balance text-center font-semibold text-4xl/[42px] tracking-tight md:text-[44px]/[50px]">
					Set up InferCRM locally
				</h2>

				<div className="flex w-full max-w-sm flex-col items-center justify-center gap-3">
					<SetupPromptButton location="closing" />
					<p className="text-center text-sm text-muted-foreground">
						Paste the prompt into your coding agent to start local setup.
					</p>
					<GitHubStarButton location="closing" />
				</div>
			</div>
		</section>
	);
}
