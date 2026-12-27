"use client";

import { Button } from "@crm/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@crm/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@crm/ui/components/dropdown-menu";
import { Field, FieldLabel } from "@crm/ui/components/field";
import { Icon } from "@crm/ui/components/icon";
import { Spinner } from "@crm/ui/components/spinner";
import { Textarea } from "@crm/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { ChevronDownIcon } from "lucide-react";
import { parseAsString, useQueryStates } from "nuqs";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import {
	type DealStage,
	isLosingStage,
	useStageOptions,
} from "@/lib/deal-stage";
import { SEARCH_PARAM } from "@/lib/search-param-keys";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";
import { DealStageIndicator } from "./deal-stage";

const closeReasonParams = {
	[SEARCH_PARAM.dialog.closeDeal]: parseAsString,
	[SEARCH_PARAM.dialog.closeStage]: parseAsString,
};

function useStageMutation(onDone?: () => void) {
	const trpc = useTRPC();
	const cache = useCrmCache();

	return useMutation(
		trpc.deals.setStage.mutationOptions({
			onSuccess: async (_, variables) => {
				await cache.deal(variables.id);
				onDone?.();
			},
			onError: (error) => toast.error(error.message),
		}),
	);
}

export function DealStageMenu({
	dealId,
	stage,
	variant = "inline",
}: {
	dealId: string;
	stage: DealStage;
	variant?: "inline" | "control";
}) {
	const [, setCloseParams] = useQueryStates(closeReasonParams);
	const setStage = useStageMutation();
	const options = useStageOptions();
	const trigger = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(
		null,
	);

	function changeOpen(next: boolean) {
		if (next) {
			setPortalContainer(
				trigger.current?.closest<HTMLElement>(
					'dialog, [role="dialog"], main',
				) ?? null,
			);
		}
		setOpen(next);
	}

	return (
		<DropdownMenu open={open} onOpenChange={changeOpen}>
			<DropdownMenuTrigger
				ref={trigger}
				asChild
				onPointerDown={(event) => {
					if (event.pointerType === "touch") event.preventDefault();
				}}
				onPointerUp={(event) => {
					if (event.pointerType === "touch" && event.isPrimary)
						changeOpen(true);
				}}
			>
				{variant === "control" ? (
					<Button
						variant="outline"
						size="sm"
						disabled={setStage.isPending}
						onClick={(event) => event.stopPropagation()}
					>
						<DealStageIndicator stage={stage} className="text-foreground" />
						<Icon icon={ChevronDownIcon} className="text-muted-foreground" />
					</Button>
				) : (
					<button
						type="button"
						onClick={(event) => event.stopPropagation()}
						disabled={setStage.isPending}
						className="flex max-w-full min-w-0 items-center text-left hover:text-foreground disabled:opacity-50"
					>
						<DealStageIndicator stage={stage} />
					</button>
				)}
			</DropdownMenuTrigger>
			<DropdownMenuContent
				portalContainer={portalContainer}
				align={variant === "control" ? "end" : "start"}
				className="min-w-52"
				onClick={(event) => event.stopPropagation()}
			>
				<DropdownMenuRadioGroup
					value={stage.id}
					onValueChange={(next) => {
						if (next === stage.id) return;
						const chosen = options.find((option) => option.id === next);
						if (!chosen) return;
						if (isLosingStage(chosen)) {
							void setCloseParams({
								[SEARCH_PARAM.dialog.closeDeal]: dealId,
								[SEARCH_PARAM.dialog.closeStage]: chosen.id,
							});
							return;
						}
						setStage.mutate({ id: dealId, stageId: chosen.id });
					}}
				>
					{options.map((option) => (
						<DropdownMenuRadioItem key={option.id} value={option.id}>
							{option.name}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function CloseReasonDialog() {
	const reasonId = useId();
	const [closeValues, setCloseParams] = useQueryStates(closeReasonParams);
	const closing = closeValues[SEARCH_PARAM.dialog.closeDeal];
	const closingStage = closeValues[SEARCH_PARAM.dialog.closeStage];
	const [reason, setReason] = useState("");

	const close = () => {
		setReason("");
		void setCloseParams({
			[SEARCH_PARAM.dialog.closeDeal]: null,
			[SEARCH_PARAM.dialog.closeStage]: null,
		});
	};

	const setStage = useStageMutation(() => {
		toast.success("Deal closed.");
		close();
	});

	const options = useStageOptions();
	const stage = options.find((option) => option.id === closingStage) ?? null;
	const open = Boolean(closing && stage);

	return (
		<Dialog open={open} onOpenChange={(next) => !next && close()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{stage ? `Move to ${stage.name}` : "Close as lost"}
					</DialogTitle>
					<DialogDescription>
						Why did this deal not go ahead? It goes on the timeline so nobody
						re-runs the same deal.
					</DialogDescription>
				</DialogHeader>

				<form
					id="close-reason"
					className="px-4"
					onSubmit={(event) => {
						event.preventDefault();
						if (!closing || !stage) return;
						setStage.mutate({
							id: closing,
							stageId: stage.id,
							closedReason: reason,
						});
					}}
				>
					<Field>
						<FieldLabel htmlFor={reasonId}>Reason</FieldLabel>
						<Textarea
							id={reasonId}
							value={reason}
							onChange={(event) => setReason(event.target.value)}
							placeholder="Went with an incumbent vendor"
							rows={3}
						/>
					</Field>
				</form>

				<DialogFooter>
					<Button
						type="submit"
						form="close-reason"
						disabled={setStage.isPending || reason.trim() === ""}
					>
						{setStage.isPending ? <Spinner /> : null}
						Save
					</Button>
					<Button variant="outline" onClick={close}>
						Cancel
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
