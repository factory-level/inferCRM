"use client";

import { IndicatorDot } from "@crm/ui/components/status-indicator";
import { cn } from "@crm/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
	type DealStage,
	dealStageTone,
	isLosingStage,
	useStageOptions,
} from "@/lib/deal-stage";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";

export function StageStepper({
	dealId,
	stage,
}: {
	dealId: string;
	stage: DealStage;
}) {
	const trpc = useTRPC();
	const cache = useCrmCache();

	const setStage = useMutation(
		trpc.deals.setStage.mutationOptions({
			onSuccess: async (result) => {
				await cache.deal(dealId);
				if (result.changed) toast.success("Stage updated.");
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	const options = useStageOptions(stage.pipelineId);
	const open = options.filter((option) => option.outcome === "OPEN");
	const won =
		stage.outcome === "WON"
			? stage
			: options.find((option) => option.outcome === "WON");
	const exited = isLosingStage(stage);
	const rail = won ? [...open, won] : open;
	const steps =
		exited || rail.some((step) => step.id === stage.id)
			? exited
				? open
				: rail
			: [...open, stage];
	const currentIndex = steps.findIndex((step) => step.id === stage.id);

	return (
		<ol className="flex w-full gap-1">
			{steps.map((option, index) => {
				const reached = !exited && index <= currentIndex;
				const current = !exited && option.id === stage.id;
				return (
					<li key={option.id} className="flex min-w-0 flex-1">
						<button
							type="button"
							aria-current={current ? "step" : undefined}
							disabled={setStage.isPending}
							onClick={() =>
								setStage.mutate({ id: dealId, stageId: option.id })
							}
							className={cn(
								"group/step flex min-w-0 flex-1 flex-col gap-2 rounded-xs text-left text-xs outline-none transition-colors focus-visible:shadow-focus disabled:pointer-events-none disabled:opacity-50",
								reached
									? "text-foreground"
									: "text-muted-foreground hover:text-foreground",
								current && "font-medium",
							)}
						>
							<span
								aria-hidden
								className={cn(
									"h-1.5 rounded-full transition-colors",
									reached
										? "bg-foreground"
										: "bg-foreground/10 group-hover/step:bg-foreground/30",
								)}
							/>
							<span className="text-pretty wrap-break-word leading-4">
								{current && option.outcome === "WON" ? (
									<StageOutcome stage={stage} />
								) : (
									option.name
								)}
							</span>
						</button>
					</li>
				);
			})}

			{exited ? (
				<li className="flex min-w-0 flex-1">
					<div className="flex min-w-0 flex-1 flex-col gap-2 text-xs leading-4">
						<span aria-hidden className="h-1.5 rounded-full bg-foreground" />
						<StageOutcome stage={stage} />
					</div>
				</li>
			) : null}
		</ol>
	);
}

function StageOutcome({ stage }: { stage: DealStage }) {
	return (
		<span className="flex min-w-0 items-baseline gap-1.5">
			<IndicatorDot
				tone={dealStageTone(stage)}
				aria-hidden="true"
				className="translate-y-px"
			/>
			<span className="text-pretty wrap-break-word">{stage.name}</span>
		</span>
	);
}
