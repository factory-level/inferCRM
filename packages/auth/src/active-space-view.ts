import type { CrmSwitchPlan, SpaceChoice } from "./inferops-apps";

export type UnavailableNotice = {
	spaceId: string;
	spaceName: string;
	inferlab: string | null;
};

export type ActiveSpaceView = {
	active: SpaceChoice | null;
	version: string | null;
	plan: CrmSwitchPlan | null;
	notice: UnavailableNotice | null;
};

export function compareVersions(a: string | null, b: string | null): number {
	if (a === b) return 0;
	if (a === null) return -1;
	if (b === null) return 1;
	const x = BigInt(a);
	const y = BigInt(b);
	return x < y ? -1 : x > y ? 1 : 0;
}

function keepNotice(
	notice: UnavailableNotice | null,
	active: SpaceChoice | null,
): UnavailableNotice | null {
	return notice && notice.spaceId === active?.id ? notice : null;
}

export function takeRead(
	view: ActiveSpaceView,
	read: {
		active: SpaceChoice | null;
		version: string | null;
		plan: CrmSwitchPlan | null;
	},
): ActiveSpaceView {
	if (compareVersions(read.version, view.version) < 0) return view;
	return {
		active: read.active,
		version: read.version,
		plan: read.plan,
		notice: keepNotice(view.notice, read.active),
	};
}

export function takeWrite(
	view: ActiveSpaceView,
	write: {
		spaceId: string;
		version: string;
		plan: CrmSwitchPlan;
		spaces: SpaceChoice[];
	},
): ActiveSpaceView {
	if (compareVersions(write.version, view.version) <= 0) return view;
	const active =
		write.spaces.find((space) => space.id === write.spaceId) ?? null;
	return {
		active,
		version: write.version,
		plan: write.plan,
		notice:
			write.plan.kind === "unavailable"
				? {
						spaceId: write.spaceId,
						spaceName: write.plan.spaceName,
						inferlab: write.plan.inferlab,
					}
				: null,
	};
}

export type SwitchWrite = {
	spaceId: string;
	version: string;
	plan: CrmSwitchPlan;
	spaces: SpaceChoice[];
};

export type AcceptedSwitch = {
	view: ActiveSpaceView;
	navigate: string | null;
};

export function acceptSwitch(
	view: ActiveSpaceView,
	write: SwitchWrite,
): AcceptedSwitch {
	const next = takeWrite(view, write);
	if (next === view) return { view, navigate: null };
	return {
		view: next,
		navigate: write.plan.kind === "crm" ? write.plan.url : null,
	};
}

export function openActive(view: ActiveSpaceView): AcceptedSwitch {
	const { active, plan } = view;
	if (!active || !plan) return { view, navigate: null };
	if (plan.kind === "crm") return { view, navigate: plan.url };
	if (plan.kind === "unavailable")
		return {
			view: {
				...view,
				notice: {
					spaceId: active.id,
					spaceName: plan.spaceName,
					inferlab: plan.inferlab,
				},
			},
			navigate: null,
		};
	return { view, navigate: null };
}
