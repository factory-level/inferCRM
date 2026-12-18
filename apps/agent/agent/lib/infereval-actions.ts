import type { ActionTarget, CaptureRun } from "@inferlab/infereval-capture";
import { activeSessionRun, type OpenRun, withRun } from "./infereval";

export type ActionCapture = {
	readonly open: OpenRun | null;
	readonly callId: string;
	readonly toolName: string;
};

export type ActionFailure = "error" | "denied";

export const NO_ACTION_CAPTURE: ActionCapture = {
	open: null,
	callId: "",
	toolName: "",
};

export type CommittedAction = {
	readonly actionId: string;
	readonly name: string;
	readonly externalId: string | null;
};

export function actionCapture(
	sessionId: string,
	callId: string,
	toolName: string,
): ActionCapture {
	return { open: activeSessionRun(sessionId), callId, toolName };
}

function actionLink(
	run: CaptureRun,
	capture: ActionCapture,
	actionId: string,
): ActionTarget {
	return {
		action_id: actionId,
		origin_run_id: run.runId,
		origin_call_id: capture.callId,
	};
}

export function recordActionCommitted(
	capture: ActionCapture,
	action: CommittedAction,
): Promise<void> {
	return withRun(capture.open, (run) => {
		run.action.committed(
			actionLink(run, capture, action.actionId),
			{ name: action.name, result: { external_id: action.externalId } },
			{ callId: capture.callId },
		);
	});
}

export function recordActionUnknown(
	capture: ActionCapture,
	actionId: string,
	reason: string,
): Promise<void> {
	return withRun(capture.open, (run) => {
		run.action.unknown(actionLink(run, capture, actionId), reason, {
			callId: capture.callId,
		});
	});
}

export function recordActionFailed(
	capture: ActionCapture,
	actionId: string,
	error: Error,
	failure: ActionFailure,
): Promise<void> {
	return withRun(capture.open, (run, open) => {
		const link = actionLink(run, capture, actionId);
		if (failure === "denied") {
			run.tool.denied(capture.callId, capture.toolName, error.message, {
				link,
			});
		} else {
			run.tool.error(capture.callId, capture.toolName, error, { link });
		}
		open.settled.add(capture.callId);
	});
}
