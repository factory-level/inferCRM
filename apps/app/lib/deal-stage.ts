"use client";

import type { StatusTone } from "@crm/ui/components/status-indicator";
import { type ChartColor, stageChartColor } from "@crm/ui/lib/chart-config";
import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc/client";

export type StageOutcome = "OPEN" | "WON" | "LOST";

export type DealStage = {
	id: string;
	name: string;
	outcome: StageOutcome;
	pipelineId: string;
	position: number;
};

export type PipelineStages = {
	id: string;
	name: string;
	stages: DealStage[];
};

export function isClosedStage(stage: Pick<DealStage, "outcome">): boolean {
	return stage.outcome !== "OPEN";
}

export function isLosingStage(stage: Pick<DealStage, "outcome">): boolean {
	return stage.outcome === "LOST";
}

export function dealStageTone(
	stage: Pick<DealStage, "outcome" | "position">,
): StatusTone {
	if (stage.outcome === "WON") return "success";
	if (stage.outcome === "LOST") return "error";
	return stage.position === 0 ? "neutral" : "info";
}

export function dealStageChartColor(
	stage: Pick<DealStage, "position">,
): ChartColor {
	return stageChartColor(stage.position);
}

export function usePipelines(): PipelineStages[] {
	const trpc = useTRPC();
	const query = useQuery({
		...trpc.pipelines.list.queryOptions({ archived: false }),
		staleTime: 60_000,
	});
	return query.data ?? [];
}

export function useStageOptions(pipelineId?: string): DealStage[] {
	const pipelines = usePipelines();
	return pipelines
		.filter((pipeline) => !pipelineId || pipeline.id === pipelineId)
		.flatMap((pipeline) => pipeline.stages);
}

export function useStageNames(): (id: string) => string {
	const trpc = useTRPC();
	const query = useQuery({
		...trpc.pipelines.list.queryOptions({ archived: true }),
		staleTime: 60_000,
	});
	const names = new Map(
		(query.data ?? []).flatMap((pipeline) =>
			pipeline.stages.map((stage) => [stage.id, stage.name] as const),
		),
	);
	return (id) => names.get(id) ?? id;
}
