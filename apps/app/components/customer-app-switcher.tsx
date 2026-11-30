"use client";

import Apps from "@carbon/icons-react/es/Apps";
import { Button } from "@crm/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@crm/ui/components/dialog";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@crm/ui/components/tooltip";
import Image from "next/image";
import { useSyncExternalStore } from "react";

export type CustomerApps = {
	name: string;
	pod: {
		inferlab?: string;
		inferos: string;
		work?: string;
		crm?: string;
	} | null;
};

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function CustomerAppSwitcher({ apps }: { apps: CustomerApps }) {
	const hydrated = useSyncExternalStore(
		subscribe,
		clientSnapshot,
		serverSnapshot,
	);
	const destinations = [
		{
			name: "inferlab",
			description: "Knowledge and operations",
			href: apps.pod?.inferlab,
		},
		{
			name: "Work",
			description: "Projects and field work",
			href: apps.pod?.work,
		},
		{
			name: "OS",
			description: "Agents and automation",
			href: apps.pod?.inferos,
		},
	].filter((app) => app.href);
	return (
		<Dialog>
			<Tooltip>
				<TooltipTrigger asChild>
					<DialogTrigger asChild>
						<Button variant="ghost" disabled={!hydrated} aria-label="Apps">
							<Apps />
							<span className="hidden md:inline">Apps</span>
						</Button>
					</DialogTrigger>
				</TooltipTrigger>
				<TooltipContent>Apps</TooltipContent>
			</Tooltip>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader className="flex-row items-center gap-3 text-left">
					<Image
						unoptimized
						src="/inferlab-animated.svg"
						width={36}
						height={36}
						alt=""
						className="rounded-md"
					/>
					<div className="grid gap-1">
						<DialogTitle>Apps</DialogTitle>
						<DialogDescription>{apps.name}</DialogDescription>
					</div>
				</DialogHeader>
				<nav aria-label="Customer apps" className="grid gap-2">
					{destinations.map((app) => (
						<a
							key={app.name}
							href={app.href}
							className="flex items-center gap-3 rounded-md p-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<Image
								unoptimized
								src="/inferlab-animated.svg"
								width={28}
								height={28}
								alt=""
								className="rounded-md"
							/>
							<span className="grid gap-1">
								<span className="font-medium">{app.name}</span>
								<span className="text-muted-foreground text-xs">
									{app.description}
								</span>
							</span>
						</a>
					))}
				</nav>
			</DialogContent>
		</Dialog>
	);
}
