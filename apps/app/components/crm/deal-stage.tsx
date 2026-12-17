import { StatusIndicator } from "@crm/ui/components/status-indicator";
import { type DealStage, dealStageTone } from "@/lib/deal-stage";

export function DealStageIndicator({
	stage,
	className,
}: {
	stage: Pick<DealStage, "name" | "outcome" | "position">;
	className?: string;
}) {
	return (
		<StatusIndicator
			tone={dealStageTone(stage)}
			label={stage.name}
			className={className}
		/>
	);
}
