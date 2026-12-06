import { StageOutcome } from "./generated/prisma/enums";

export const DEFAULT_PIPELINE_ID = "pipeline_default";

export const DEFAULT_STAGE_IDS = {
	demoBooked: "stage_demo_booked",
	qualifiedToBuy: "stage_qualified_to_buy",
	decisionMakerBoughtIn: "stage_decision_maker_bought_in",
	contractSent: "stage_contract_sent",
	closedWon: "stage_closed_won",
	closedLost: "stage_closed_lost",
	unqualified: "stage_unqualified",
} as const;

export const STAGE_SELECT = {
	id: true,
	name: true,
	outcome: true,
	pipelineId: true,
	position: true,
} as const;

export const OPEN_STAGE_WHERE = { stage: { outcome: StageOutcome.OPEN } };

export const CLOSED_STAGE_WHERE = {
	stage: { outcome: { in: [StageOutcome.WON, StageOutcome.LOST] } },
};

export function isClosedOutcome(outcome: StageOutcome): boolean {
	return outcome !== StageOutcome.OPEN;
}

export function isLosingOutcome(outcome: StageOutcome): boolean {
	return outcome === StageOutcome.LOST;
}
