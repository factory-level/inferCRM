"use client";

import {
	type ActiveSpaceView,
	acceptSwitch,
	openActive,
	takeRead,
} from "@crm/auth/active-space-view";
import type { CrmSwitchPlan, SpaceChoice } from "@crm/auth/inferops-apps";
import { useCallback, useEffect, useRef, useState } from "react";

type Switched = {
	plan: CrmSwitchPlan;
	activeSpaceId: string;
	activeSpaceVersion: string;
};

export type SwitchOutcome = { ok: true } | { ok: false; message: string };

async function postSwitch(
	spaceId: string,
): Promise<({ ok: true } & Switched) | { ok: false; message: string }> {
	try {
		const response = await fetch("/api/inferops/active-space", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ spaceId }),
		});
		const body = (await response.json().catch(() => null)) as
			| (Partial<Switched> & { message?: string })
			| null;
		if (
			!response.ok ||
			!body?.plan ||
			!body.activeSpaceId ||
			!body.activeSpaceVersion
		)
			return {
				ok: false,
				message:
					body?.message ?? `The Space switch failed (${response.status}).`,
			};
		return {
			ok: true,
			plan: body.plan,
			activeSpaceId: body.activeSpaceId,
			activeSpaceVersion: body.activeSpaceVersion,
		};
	} catch {
		return { ok: false, message: "The Space switch failed. Try again." };
	}
}

export function useCrmSpaceSwitch({
	spaces,
	active,
	version,
	activePlan,
	navigate,
	refresh,
}: {
	spaces: SpaceChoice[];
	active: SpaceChoice | null;
	version: string | null;
	activePlan: CrmSwitchPlan | null;
	navigate: (url: string) => void;
	refresh: () => void;
}) {
	const latest = useRef<ActiveSpaceView>({
		active,
		version,
		plan: activePlan,
		notice: null,
	});
	const [view, setView] = useState(latest.current);
	const update = useCallback((next: ActiveSpaceView) => {
		latest.current = next;
		setView(next);
	}, []);

	useEffect(() => {
		update(takeRead(latest.current, { active, version, plan: activePlan }));
	}, [active, version, activePlan, update]);

	const choose = useCallback(
		async (spaceId: string): Promise<SwitchOutcome> => {
			const result = await postSwitch(spaceId);
			if (!result.ok) return result;
			const accepted = acceptSwitch(latest.current, {
				spaceId: result.activeSpaceId,
				version: result.activeSpaceVersion,
				plan: result.plan,
				spaces,
			});
			update(accepted.view);
			if (accepted.navigate) navigate(accepted.navigate);
			else refresh();
			return { ok: true };
		},
		[spaces, navigate, refresh, update],
	);

	const open = useCallback(() => {
		const opened = openActive(latest.current);
		update(opened.view);
		if (opened.navigate) navigate(opened.navigate);
	}, [navigate, update]);

	return { view, choose, open };
}
