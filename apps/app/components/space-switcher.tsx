"use client";

import {
	type ActiveSpaceView,
	takeRead,
	takeWrite,
} from "@crm/auth/active-space-view";
import { Button } from "@crm/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@crm/ui/components/dropdown-menu";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useReducer, useState } from "react";
import { toast } from "sonner";
import { useHydrated } from "@/lib/use-hydrated";

export type SpaceChoice = { id: string; name: string };

type Plan =
	| { kind: "here" }
	| { kind: "crm"; url: string }
	| { kind: "unavailable"; spaceName: string; inferlab: string | null };

type Switched = {
	plan: Plan;
	activeSpaceId: string;
	activeSpaceVersion: string;
};

async function switchSpace(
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

type Action =
	| { kind: "read"; active: SpaceChoice | null; version: string | null }
	| ({ kind: "write"; spaceId: string; version: string; plan: Plan } & {
			spaces: SpaceChoice[];
	  })
	| { kind: "notice"; notice: ActiveSpaceView["notice"] };

function reduce(view: ActiveSpaceView, action: Action): ActiveSpaceView {
	if (action.kind === "read") return takeRead(view, action);
	if (action.kind === "write") return takeWrite(view, action);
	return { ...view, notice: action.notice };
}

export function CrmSpaceSwitcher({
	spaces,
	own,
	active: readActive,
	version: readVersion,
	activePlan,
}: {
	spaces: SpaceChoice[];
	own: SpaceChoice | null;
	active: SpaceChoice | null;
	version: string | null;
	activePlan: Plan | null;
}) {
	const hydrated = useHydrated();
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [view, dispatch] = useReducer(reduce, {
		active: readActive,
		version: readVersion,
		notice: null,
	});
	useEffect(() => {
		dispatch({ kind: "read", active: readActive, version: readVersion });
	}, [readActive, readVersion]);
	const { active, notice: unavailable } = view;

	useEffect(() => {
		const reread = () => {
			if (document.visibilityState === "visible") router.refresh();
		};
		window.addEventListener("focus", reread);
		document.addEventListener("visibilitychange", reread);
		return () => {
			window.removeEventListener("focus", reread);
			document.removeEventListener("visibilitychange", reread);
		};
	}, [router]);

	const choose = async (spaceId: string) => {
		setBusy(true);
		const result = await switchSpace(spaceId);
		setBusy(false);
		if (!result.ok) {
			toast.error(`Your Space did not change. ${result.message}`);
			return;
		}
		dispatch({
			kind: "write",
			spaceId: result.activeSpaceId,
			version: result.activeSpaceVersion,
			plan: result.plan,
			spaces,
		});
		if (result.plan.kind === "crm") {
			window.location.assign(result.plan.url);
			return;
		}
		router.refresh();
	};

	const open = (space: SpaceChoice) => {
		if (activePlan?.kind === "crm") window.location.assign(activePlan.url);
		else if (activePlan?.kind === "unavailable")
			dispatch({
				kind: "notice",
				notice: {
					spaceId: space.id,
					spaceName: activePlan.spaceName,
					inferlab: activePlan.inferlab,
				},
			});
	};

	if (spaces.length === 0) return null;
	const mismatch = active && own && active.id !== own.id ? active : null;

	return (
		<div className="flex items-center gap-2">
			{mismatch ? (
				<span
					data-testid="space-mismatch"
					className="hidden text-muted-foreground text-xs lg:inline"
				>
					Your active Space is {mismatch.name}. This CRM is for {own?.name}.
				</span>
			) : null}
			{unavailable ? (
				<span
					data-testid="space-unavailable"
					role="status"
					className="text-muted-foreground text-xs"
				>
					The CRM is not set up for {unavailable.spaceName}. This CRM stays on{" "}
					{own?.name ?? "its own Space"}.{" "}
					{unavailable.inferlab ? (
						<a className="underline" href={unavailable.inferlab}>
							Open inferlab
						</a>
					) : null}
				</span>
			) : null}
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						disabled={!hydrated || busy}
						aria-label="Space"
					>
						<span className="max-w-40 truncate">
							{own?.name ?? "Choose a Space"}
						</span>
						<ChevronsUpDownIcon aria-hidden />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{mismatch ? (
						<>
							<DropdownMenuLabel>
								Active Space: {mismatch.name}
							</DropdownMenuLabel>
							<DropdownMenuItem onSelect={() => open(mismatch)}>
								Open {mismatch.name}
							</DropdownMenuItem>
							{own ? (
								<DropdownMenuItem onSelect={() => void choose(own.id)}>
									Stay in {own.name}
								</DropdownMenuItem>
							) : null}
							<DropdownMenuSeparator />
						</>
					) : null}
					<DropdownMenuLabel>Spaces</DropdownMenuLabel>
					{spaces.map((space) => (
						<DropdownMenuItem
							key={space.id}
							onSelect={() => void choose(space.id)}
						>
							{space.name}
							{space.id === own?.id ? (
								<CheckIcon aria-label="This CRM" className="ml-auto" />
							) : null}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
