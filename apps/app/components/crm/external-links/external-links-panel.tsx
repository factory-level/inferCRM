"use client";

import {
	Alert,
	AlertAction,
	AlertDescription,
	AlertTitle,
} from "@crm/ui/components/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@crm/ui/components/alert-dialog";
import { Button } from "@crm/ui/components/button";
import { Icon } from "@crm/ui/components/icon";
import { SimpleTable, SimpleTableRow } from "@crm/ui/components/simple-table";
import { Spinner } from "@crm/ui/components/spinner";
import { TableCell } from "@crm/ui/components/table";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FolderKanbanIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DetailSheetEmpty } from "@/components/detail-sheet";
import { LocalDay } from "@/components/local-date-time";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/types";

type ExternalLink = RouterOutputs["externalLinks"]["list"]["links"][number];

type ExternalLinksRecord = { kind: "company" | "deal"; id: string };

const SUBJECT_LABEL = {
	project: "Project",
	work_item: "Work item",
	location: "Location",
} satisfies Record<ExternalLink["subjectKind"], string>;

const COLUMNS = [
	{ id: "item", header: "Item", className: "pl-0" },
	{
		id: "kind",
		header: "Kind",
		width: "w-28",
		className: "@max-xl/simple-table:hidden",
	},
	{
		id: "linked",
		header: "Linked",
		width: "w-36",
		className: "@max-xl/simple-table:hidden",
	},
	{
		id: "actions",
		srLabel: "Actions",
		width: "w-32",
		className: "px-0 @max-2xs/simple-table:w-auto",
	},
];

export function ExternalLinksPanel({
	record,
}: {
	record: ExternalLinksRecord;
}) {
	const trpc = useTRPC();
	const [removing, setRemoving] = useState<ExternalLink | null>(null);
	const trigger = useRef<HTMLButtonElement | null>(null);

	const query = useQuery(
		trpc.externalLinks.list.queryOptions({
			objectType: record.kind,
			objectId: record.id,
		}),
	);

	if (query.isPending) {
		return (
			<Alert>
				<Spinner />
				<AlertTitle>Loading projects and work…</AlertTitle>
			</Alert>
		);
	}

	if (query.isError) {
		return (
			<Alert variant="destructive">
				<AlertTitle>Projects and work could not be loaded.</AlertTitle>
				<AlertDescription>{query.error.message}</AlertDescription>
				<AlertAction>
					<Button variant="outline" size="sm" onClick={() => query.refetch()}>
						Try again
					</Button>
				</AlertAction>
			</Alert>
		);
	}

	const { links, hidden, unavailable } = query.data;
	const notShown = (
		<>
			{hidden > 0 ? (
				<p className="pt-2 text-muted-foreground text-sm">
					{hidden === 1
						? "1 more item is linked that you can't see in InferOps."
						: `${hidden} more items are linked that you can't see in InferOps.`}
				</p>
			) : null}
			{unavailable > 0 ? (
				<Alert variant="destructive">
					<AlertTitle>
						{unavailable === 1
							? "1 linked item could not be checked in InferOps."
							: `${unavailable} linked items could not be checked in InferOps.`}
					</AlertTitle>
					<AlertAction>
						<Button variant="outline" size="sm" onClick={() => query.refetch()}>
							Try again
						</Button>
					</AlertAction>
				</Alert>
			) : null}
		</>
	);

	if (links.length === 0) {
		return (
			<>
				{hidden === 0 && unavailable === 0 ? (
					<DetailSheetEmpty
						icon={FolderKanbanIcon}
						title="No projects or work"
						description="No projects or work refer to this record yet."
					/>
				) : null}
				{notShown}
			</>
		);
	}

	return (
		<>
			<SimpleTable
				variant="panel"
				columns={COLUMNS}
				headerClassName="@max-2xs/simple-table:sr-only"
			>
				{links.map((link) => (
					<ExternalLinkRow
						key={link.referenceId}
						link={link}
						onRemove={(button) => {
							trigger.current = button;
							setRemoving(link);
						}}
					/>
				))}
			</SimpleTable>
			{notShown}

			<RemoveExternalLink
				link={removing}
				onClose={() => setRemoving(null)}
				restoreFocus={() => {
					if (trigger.current?.isConnected) {
						trigger.current.focus();
						return true;
					}
					return false;
				}}
			/>
		</>
	);
}

function ExternalLinkRow({
	link,
	onRemove,
}: {
	link: ExternalLink;
	onRemove: (button: HTMLButtonElement) => void;
}) {
	const kind = SUBJECT_LABEL[link.subjectKind];
	const date = <LocalDay date={link.createdAt} />;
	return (
		<SimpleTableRow className="@max-2xs/simple-table:grid @max-2xs/simple-table:grid-cols-1">
			<TableCell className="wrap-anywhere py-2.5 pr-3 pl-0 whitespace-normal @max-2xs/simple-table:pr-0">
				<div className="font-medium">{link.title}</div>
				<div className="flex flex-wrap gap-x-2 text-muted-foreground text-xs @xl/simple-table:hidden">
					<span>{kind}</span>
					<span>{date}</span>
				</div>
			</TableCell>
			<TableCell className="px-3 py-2.5 whitespace-normal text-muted-foreground @max-xl/simple-table:hidden">
				{kind}
			</TableCell>
			<TableCell className="px-3 py-2.5 whitespace-normal text-muted-foreground @max-xl/simple-table:hidden">
				{date}
			</TableCell>
			<TableCell className="px-0 py-2.5 @max-2xs/simple-table:pt-0">
				<div className="flex flex-wrap items-center justify-end gap-1 @max-2xs/simple-table:justify-start">
					<Button asChild variant="outline">
						<a href={link.href} target="_blank" rel="noopener noreferrer">
							Open<span className="sr-only"> {link.title} in a new tab</span>
						</a>
					</Button>
					<Button
						variant="ghost"
						size="icon-lg"
						onClick={(event) => onRemove(event.currentTarget)}
					>
						<Icon icon={Trash2Icon} />
						<span className="sr-only">Remove link to {link.title}</span>
					</Button>
				</div>
			</TableCell>
		</SimpleTableRow>
	);
}

function RemoveExternalLink({
	link,
	onClose,
	restoreFocus,
}: {
	link: ExternalLink | null;
	onClose: () => void;
	restoreFocus: () => boolean;
}) {
	const trpc = useTRPC();
	const cache = useCrmCache();

	const remove = useMutation(
		trpc.externalLinks.remove.mutationOptions({
			onSuccess: () => {
				toast.success("The link was removed.");
				onClose();
				void cache.externalLinks();
			},
			onError: (error) => {
				toast.error(error.message);
				void cache.externalLinks();
			},
		}),
	);

	return (
		<AlertDialog
			open={link !== null}
			onOpenChange={(open) => {
				if (!open && !remove.isPending) onClose();
			}}
		>
			<AlertDialogContent
				onCloseAutoFocus={(event) => {
					if (restoreFocus()) event.preventDefault();
				}}
			>
				<AlertDialogHeader>
					<AlertDialogTitle>
						Remove the link to {link ? link.title : "this item"}?
					</AlertDialogTitle>
					<AlertDialogDescription>
						InferOps removes its reference first. Then the CRM removes the link
						here. You can't undo this.
					</AlertDialogDescription>
				</AlertDialogHeader>

				<AlertDialogFooter>
					<AlertDialogCancel disabled={remove.isPending}>
						Cancel
					</AlertDialogCancel>
					<AlertDialogAction
						variant="destructive"
						disabled={remove.isPending}
						onClick={(event) => {
							event.preventDefault();
							if (link) remove.mutate({ referenceId: link.referenceId });
						}}
					>
						{remove.isPending ? <Spinner /> : null}
						Remove link
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
