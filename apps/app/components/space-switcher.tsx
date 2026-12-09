"use client";

import type { CrmSwitchPlan, SpaceChoice } from "@crm/auth/inferops-apps";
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
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useCrmSpaceSwitch } from "@/lib/use-crm-space-switch";
import { useHydrated } from "@/lib/use-hydrated";

export type { SpaceChoice };

const assign = (url: string) => window.location.assign(url);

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
	activePlan: CrmSwitchPlan | null;
}) {
	const hydrated = useHydrated();
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const refresh = useCallback(() => router.refresh(), [router]);
	const {
		view,
		choose: switchTo,
		open,
	} = useCrmSpaceSwitch({
		spaces,
		active: readActive,
		version: readVersion,
		activePlan,
		navigate: assign,
		refresh,
	});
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
		const result = await switchTo(spaceId);
		setBusy(false);
		if (!result.ok) toast.error(`Your Space did not change. ${result.message}`);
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
							<DropdownMenuItem onSelect={open}>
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
