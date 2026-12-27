"use client";

import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@crm/ui/components/table";
import {
	ROW_ACCENT,
	ROW_ACCENT_EXPANDABLE,
} from "@crm/ui/lib/row-accent";
import { cn } from "@crm/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

export type SimpleTableColumn = {
	id: string;
	header?: ReactNode;
	srLabel?: string;
	width?: string;
	align?: "left" | "right" | "center";
	className?: string;
};

const ALIGN_CLASS = {
	left: "",
	right: "text-right",
	center: "text-center",
} as const;

const PANEL_SURFACE = {
	popover: "bg-popover [&_th]:bg-popover",
	page: "bg-background [&_th]:bg-background",
	card: "bg-card [&_th]:bg-card",
} as const;

export function SimpleTable({
	columns,
	children,
	variant = "default",
	surface = "popover",
	className,
	containerClassName,
	scrollLabel,
	headerClassName,
	headerRowClassName,
	headerHeight,
}: {
	columns: SimpleTableColumn[];
	children: ReactNode;
	variant?: "default" | "panel";
	surface?: keyof typeof PANEL_SURFACE;
	className?: string;
	containerClassName?: string;
	scrollLabel?: string;
	headerClassName?: string;
	headerRowClassName?: string;
	headerHeight?: string;
}) {
	const panel = variant === "panel";

	return (
		<Table
			scrollLabel={scrollLabel}
			className={cn(
				"w-full",
				panel && "table-fixed [&_td>*]:max-w-full",
				scrollLabel &&
					"min-w-2xl [&_td]:wrap-anywhere [&_td]:whitespace-normal [&_td_.truncate]:wrap-anywhere [&_td_.truncate]:whitespace-normal [&_th]:whitespace-normal",
				className,
			)}
			containerClassName={cn(
				panel &&
					"@container/simple-table min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
				scrollLabel && "overflow-x-auto [@media(max-height:30rem)]:min-h-40",
				!panel && "rounded-lg border bg-card",
				containerClassName,
			)}
		>
			<TableHeader
				className={cn(
					panel && ["sticky top-0 z-10", PANEL_SURFACE[surface]],
					!panel &&
						"bg-muted [&_tr]:border-0 [&_tr]:shadow-[inset_0_-1px_0_var(--border)]",
					headerClassName,
				)}
			>
				<TableRow className={cn("hover:bg-transparent", headerRowClassName)}>
					{columns.map((column) => (
						<TableHead
							key={column.id}
							className={cn(
								headerHeight ?? "h-9",
								"px-3 font-normal text-muted-foreground",
								column.width,
								ALIGN_CLASS[column.align ?? "left"],
								column.className,
							)}
						>
							{column.header ?? (
								<span className="sr-only">{column.srLabel}</span>
							)}
						</TableHead>
					))}
				</TableRow>
			</TableHeader>
			<TableBody>{children}</TableBody>
		</Table>
	);
}

export function SimpleTableRow({
	clickable,
	expandable,
	className,
	...props
}: ComponentProps<typeof TableRow> & {
	clickable?: boolean;
	expandable?: boolean;
}) {
	return (
		<TableRow
			className={cn(
				clickable
					? expandable
						? ROW_ACCENT_EXPANDABLE
						: ROW_ACCENT
					: "hover:bg-transparent",
				className,
			)}
			{...props}
		/>
	);
}
