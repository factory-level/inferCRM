"use client";

import { Button } from "@crm/ui/components/button";
import { Combobox, type ComboboxOption } from "@crm/ui/components/combobox";
import { EmptyCellValue } from "@crm/ui/components/empty-cell";
import { Field, FieldLabel } from "@crm/ui/components/field";
import { Icon } from "@crm/ui/components/icon";
import { PersonAvatar } from "@crm/ui/components/person-avatar";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@crm/ui/components/select";
import { SimpleTable, SimpleTableRow } from "@crm/ui/components/simple-table";
import { TableCell } from "@crm/ui/components/table";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@crm/ui/components/tooltip";
import { useSearchInput } from "@crm/ui/hooks/use-search-input";
import { useMutation, useQuery } from "@tanstack/react-query";
import { StarIcon, UnlinkIcon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { contactName } from "@/components/crm/contact-name";
import { OwnerCell } from "@/components/crm/owner-cell";
import { DetailSheetSection } from "@/components/detail-sheet";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/types";
import { useOpenRecord } from "./record-stack";

type Customer = RouterOutputs["companies"]["byId"];
type Section = Customer["contactSections"][number];
type Group = RouterOutputs["contactGroups"]["list"][number];

const NO_GROUP = "none";

export function customerContactCount(customer: Customer): number {
	return customer.contactSections.reduce(
		(total, section) => total + section.contacts.length,
		0,
	);
}

function columnsFor(grouped: boolean) {
	return [
		{ id: "primary", srLabel: "Primary", width: "w-10", className: "pl-0" },
		{
			id: "name",
			header: "Name",
			className: "@max-md/simple-table:w-[calc(55cqw-1rem)]",
			width: grouped ? "w-[26%]" : "w-[30%]",
		},
		{
			id: "title",
			header: "Title",
			className: "@max-md/simple-table:w-[calc(45cqw-1.5rem)]",
			width: grouped ? "w-[18%]" : "w-[24%]",
		},
		{
			id: "email",
			header: "Email",
			className: "@max-md/simple-table:w-auto",
			width: grouped ? "w-[22%]" : "w-[26%]",
		},
		...(grouped ? [{ id: "group", header: "Group", width: "w-[18%]" }] : []),
		{ id: "owner", header: "Owner", width: grouped ? "w-[16%]" : "w-[20%]" },
		{ id: "unlink", srLabel: "Unlink", width: "w-10" },
	];
}

export function CustomerContactSections({ customer }: { customer: Customer }) {
	const trpc = useTRPC();
	const cache = useCrmCache();
	const openRecord = useOpenRecord();
	const groups = useQuery(trpc.contactGroups.list.queryOptions());
	const configured = groups.data ?? [];
	const grouped = configured.length > 0;
	const columns = columnsFor(grouped);
	const refresh = () => cache.company(customer.id);
	const fail = (error: { message: string }) => toast.error(error.message);

	const setPrimary = useMutation(
		trpc.companies.setPrimaryContact.mutationOptions({
			onSuccess: refresh,
			onError: fail,
		}),
	);
	const setGroup = useMutation(
		trpc.companies.setContactGroup.mutationOptions({
			onSuccess: refresh,
			onError: fail,
		}),
	);
	const unlink = useMutation(
		trpc.companies.unlinkContact.mutationOptions({
			onSuccess: refresh,
			onError: fail,
		}),
	);

	const everyone = customer.contactSections.flatMap((section) =>
		section.contacts.map((contact) => ({
			kind: "contact" as const,
			id: contact.id,
		})),
	);

	const table = (section: Section) => (
		<SimpleTable
			variant="panel"
			scrollLabel="Related contacts"
			columns={columns}
		>
			{section.contacts.map((contact) => {
				const name = contactName(contact);
				const unlinkable = !contact.isPrimary && !contact.worksHere;
				return (
					<SimpleTableRow
						key={contact.id}
						clickable
						onClick={() =>
							openRecord({ kind: "contact", id: contact.id }, everyone)
						}
					>
						<TableCell className="w-10 py-2.5 pl-0">
							<Tooltip>
								<TooltipTrigger asChild>
									<Button
										variant="ghost"
										size="icon-xs"
										aria-pressed={contact.isPrimary}
										disabled={contact.isPrimary || setPrimary.isPending}
										onClick={(event) => {
											event.stopPropagation();
											setPrimary.mutate({
												companyId: customer.id,
												contactId: contact.id,
											});
										}}
									>
										<Icon
											icon={StarIcon}
											className={contact.isPrimary ? "fill-current" : undefined}
										/>
										<span className="sr-only">
											{contact.isPrimary ? "Primary contact" : "Make primary"}
										</span>
									</Button>
								</TooltipTrigger>
								<TooltipContent>
									{contact.isPrimary ? "Primary contact" : "Make primary"}
								</TooltipContent>
							</Tooltip>
						</TableCell>
						<TableCell className="truncate px-3 py-2.5 font-medium">
							<span className="flex min-w-0 items-center gap-2">
								<PersonAvatar
									src={contact.imageUrl}
									name={name}
									email={contact.email}
									size="sm"
								/>
								<span className="truncate">{name}</span>
								{contact.worksHere ? null : (
									<span className="shrink-0 font-normal text-muted-foreground text-xs">
										Linked
									</span>
								)}
							</span>
						</TableCell>
						<TableCell className="truncate px-3 py-2.5">
							{contact.title ?? <EmptyCellValue />}
						</TableCell>
						<TableCell className="truncate px-3 py-2.5 text-muted-foreground">
							{contact.email ?? <EmptyCellValue />}
						</TableCell>
						{grouped ? (
							<TableCell
								className="px-3 py-1.5"
								onClick={(event) => event.stopPropagation()}
							>
								<GroupSelect
									groups={configured}
									value={section.group?.id ?? null}
									disabled={setGroup.isPending}
									label={`Group for ${name}`}
									onChange={(groupId) =>
										setGroup.mutate({
											companyId: customer.id,
											contactId: contact.id,
											groupId,
										})
									}
								/>
							</TableCell>
						) : null}
						<TableCell className="px-3 py-2.5">
							<OwnerCell owner={contact.owner} />
						</TableCell>
						<TableCell className="w-10 py-2.5">
							{unlinkable ? (
								<Tooltip>
									<TooltipTrigger asChild>
										<Button
											variant="ghost"
											size="icon-xs"
											disabled={unlink.isPending}
											onClick={(event) => {
												event.stopPropagation();
												unlink.mutate({
													companyId: customer.id,
													contactId: contact.id,
												});
											}}
										>
											<Icon icon={UnlinkIcon} />
											<span className="sr-only">
												Unlink {name} from this customer
											</span>
										</Button>
									</TooltipTrigger>
									<TooltipContent>Unlink from this customer</TooltipContent>
								</Tooltip>
							) : null}
						</TableCell>
					</SimpleTableRow>
				);
			})}
		</SimpleTable>
	);

	if (!grouped && customer.contactSections.length <= 1) {
		const only = customer.contactSections[0];
		return only ? table(only) : null;
	}

	return (
		<>
			{customer.contactSections.map((section) => (
				<DetailSheetSection
					key={section.group?.id ?? NO_GROUP}
					title={section.group?.name ?? "No group"}
				>
					{table(section)}
				</DetailSheetSection>
			))}
		</>
	);
}

function GroupSelect({
	groups,
	value,
	disabled,
	label,
	onChange,
}: {
	groups: Group[];
	value: string | null;
	disabled: boolean;
	label: string;
	onChange: (groupId: string | null) => void;
}) {
	return (
		<Select
			value={value ?? NO_GROUP}
			onValueChange={(next) => onChange(next === NO_GROUP ? null : next)}
		>
			<SelectTrigger
				size="sm"
				className="w-full"
				aria-label={label}
				disabled={disabled}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={NO_GROUP}>No group</SelectItem>
				{groups.map((group) => (
					<SelectItem key={group.id} value={group.id}>
						{group.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

export function LinkCustomerContact({
	customerId,
	onDone,
}: {
	customerId: string;
	onDone: () => void;
}) {
	const trpc = useTRPC();
	const cache = useCrmCache();
	const personId = useId();
	const groupId = useId();
	const [query, setQuery] = useState("");
	const [text, setText] = useSearchInput(query, setQuery);
	const [contactId, setContactId] = useState("");
	const [group, setGroupChoice] = useState<string>(NO_GROUP);

	const groups = useQuery(trpc.contactGroups.list.queryOptions());
	const people = useQuery({
		...trpc.contacts.list.queryOptions({ q: query, pageSize: 20 }),
		placeholderData: (previous) => previous,
	});
	const options: ComboboxOption[] = (people.data?.rows ?? []).map(
		(contact) => ({
			value: contact.id,
			label: contactName(contact),
			hint: contact.email ?? contact.title ?? undefined,
		}),
	);

	const link = useMutation(
		trpc.companies.linkContact.mutationOptions({
			onSuccess: async () => {
				await cache.company(customerId);
				onDone();
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	return (
		<form
			className="flex flex-wrap items-end gap-3 pb-3"
			onSubmit={(event) => {
				event.preventDefault();
				if (!contactId) return;
				link.mutate({
					companyId: customerId,
					contactId,
					groupId: group === NO_GROUP ? undefined : group,
				});
			}}
		>
			<Field className="min-w-56 flex-1">
				<FieldLabel htmlFor={personId}>Contact</FieldLabel>
				<Combobox
					id={personId}
					value={contactId}
					onValueChange={setContactId}
					options={options}
					placeholder="Choose a contact"
					searchPlaceholder="Search contacts…"
					empty={people.isFetching ? "Searching…" : "No contact matches."}
					search={text}
					onSearchChange={setText}
					stale={people.isFetching || text.trim() !== query.trim()}
				/>
			</Field>
			{(groups.data?.length ?? 0) > 0 ? (
				<Field className="w-48">
					<FieldLabel htmlFor={groupId}>Group</FieldLabel>
					<Select value={group} onValueChange={setGroupChoice}>
						<SelectTrigger id={groupId} className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value={NO_GROUP}>No group</SelectItem>
							{groups.data?.map((entry) => (
								<SelectItem key={entry.id} value={entry.id}>
									{entry.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</Field>
			) : null}
			<Button type="submit" size="sm" disabled={!contactId || link.isPending}>
				Link contact
			</Button>
			<Button type="button" variant="ghost" size="sm" onClick={onDone}>
				Cancel
			</Button>
		</form>
	);
}
