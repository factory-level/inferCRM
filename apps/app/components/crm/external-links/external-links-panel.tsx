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
import { Link } from "@crm/ui/components/link";
import { SimpleTable, SimpleTableRow } from "@crm/ui/components/simple-table";
import { Spinner } from "@crm/ui/components/spinner";
import { TableCell } from "@crm/ui/components/table";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FolderKanbanIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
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
	{ id: "item", header: "Item", width: "w-[46%]", className: "pl-0" },
	{ id: "kind", header: "Kind", width: "w-[18%]" },
	{ id: "linked", header: "Linked", width: "w-[18%]" },
	{ id: "open", header: "Open", width: "w-[12%]" },
	{ id: "remove", srLabel: "Remove", width: "w-10" },
];

export function ExternalLinksPanel({
	record,
}: {
	record: ExternalLinksRecord;
}) {
	const trpc = useTRPC();
	const [removing, setRemoving] = useState<ExternalLink | null>(null);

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
			<SimpleTable variant="panel" columns={COLUMNS}>
				{links.map((link) => (
					<ExternalLinkRow
						key={link.referenceId}
						link={link}
						onRemove={() => setRemoving(link)}
					/>
				))}
			</SimpleTable>
			{notShown}

			<RemoveExternalLink link={removing} onClose={() => setRemoving(null)} />
		</>
	);
}

function ExternalLinkRow({
	link,
	onRemove,
}: {
	link: ExternalLink;
	onRemove: () => void;
}) {
	return (
		<SimpleTableRow>
			<TableCell className="truncate py-2.5 pr-3 pl-0 font-medium">
				{link.title}
			</TableCell>
			<TableCell className="truncate px-3 py-2.5 text-muted-foreground">
				{SUBJECT_LABEL[link.subjectKind]}
			</TableCell>
			<TableCell className="px-3 py-2.5 text-muted-foreground">
				<LocalDay date={link.createdAt} />
			</TableCell>
			<TableCell className="truncate px-3 py-2.5">
				<Link
					variant="quiet"
					href={link.href}
					target="_blank"
					rel="noopener noreferrer"
				>
					Open
				</Link>
			</TableCell>
			<TableCell className="w-10 py-2.5">
				<Button variant="ghost" size="icon-xs" onClick={onRemove}>
					<Icon icon={Trash2Icon} />
					<span className="sr-only">Remove link to {link.title}</span>
				</Button>
			</TableCell>
		</SimpleTableRow>
	);
}

function RemoveExternalLink({
	link,
	onClose,
}: {
	link: ExternalLink | null;
	onClose: () => void;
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
			<AlertDialogContent>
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
