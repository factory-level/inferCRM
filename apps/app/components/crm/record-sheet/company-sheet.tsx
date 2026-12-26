"use client";

import type { FieldValueJson } from "@crm/db/fields";
import { Button } from "@crm/ui/components/button";
import { EmptyCellValue } from "@crm/ui/components/empty-cell";
import {
	EntityLogo,
	type EntityLogoTone,
} from "@crm/ui/components/entity-logo";
import { Icon } from "@crm/ui/components/icon";
import {
	RecordFigure,
	RecordSection,
	type RecordSheetTab,
} from "@crm/ui/components/record-sheet";
import { SimpleTable, SimpleTableRow } from "@crm/ui/components/simple-table";
import { TableCell } from "@crm/ui/components/table";
import { formatMoney } from "@crm/ui/lib/format";
import { useMutation, useQuery } from "@tanstack/react-query";
import { HandshakeIcon, LinkIcon, PlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AgentPanel } from "@/components/crm/agent-panel";
import { EnrichmentActions } from "@/components/crm/enrichment-actions";
import { EnrichmentIndicator } from "@/components/crm/enrichment-status";
import { ExternalLinksPanel } from "@/components/crm/external-links/external-links-panel";
import { FieldsCog, RecordFields } from "@/components/crm/fields/record-fields";
import {
	InlineField,
	InlineSelectField,
	savingValue,
} from "@/components/crm/inline-field";
import { OwnerCell } from "@/components/crm/owner-cell";
import { CompanySocials } from "@/components/crm/social-links";
import { DealStageMenu } from "@/components/crm/stage-change";
import { Timeline } from "@/components/crm/timeline/timeline";
import { WebsiteActivity } from "@/components/crm/website-activity";
import {
	DetailSheetEmpty,
	DetailSheetLoaded,
	DetailSheetPending,
	DetailSheetProperties,
	DetailSheetProse,
	DetailSheetSection,
} from "@/components/detail-sheet";
import { LocalDay } from "@/components/local-date-time";
import { ENRICHMENT_POLL_MS, isEnriching } from "@/lib/enrichment-status";
import { savingField } from "@/lib/pending-field";
import { entityLogoTone } from "@/lib/recent-records";
import { hasCompanyLinks } from "@/lib/social-links";
import { useCrmCache } from "@/lib/trpc/cache";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/types";
import { useAgentEnabled } from "@/lib/use-agent-enabled";
import { useIntegratedWorkspace } from "@/lib/workspace-mode";
import {
	CustomerContactSections,
	customerContactCount,
	LinkCustomerContact,
} from "./customer-contacts";
import { QuickAddContact, QuickAddDeal } from "./quick-add";
import { RecordActions } from "./record-actions";
import {
	AddRow,
	DealAmount,
	DomainLink,
	MetaLine,
	RecordSheetFrame,
} from "./record-parts";
import { useOpenRecord, useRecordSheetView } from "./record-stack";

type Company = RouterOutputs["companies"]["byId"];

const UNASSIGNED = "unassigned";

function pendingFields(company: Company): string[] {
	const missing: string[] = [];
	if (!company.industry) missing.push("industry");
	if (!company.description) missing.push("description");
	if (!hasCompanyLinks(company)) missing.push("social links");
	return missing;
}

function companyConsequence(company: Company): string {
	const deals = company.deals.length;
	const contacts = company.contacts.length;

	const gone =
		deals > 0
			? `${deals === 1 ? "Its one deal" : `All ${deals} of its deals`} and everything filed against the account go too.`
			: "Everything filed against the account goes too.";

	const kept =
		contacts > 0
			? ` ${contacts === 1 ? "The one person" : `The ${contacts} people`} who work there stay in the CRM, without a company.`
			: "";

	return gone + kept;
}

const DEAL_COLUMNS = [
	{
		id: "deal",
		header: "Deal",
		width: "w-[32%] @max-md/simple-table:w-[56cqw]",
		className: "pl-0",
	},
	{
		id: "stage",
		header: "Stage",
		width: "w-[24%] @max-md/simple-table:w-[44cqw]",
	},
	{
		id: "amount",
		header: "Amount",
		width: "w-[16%]",
		align: "right" as const,
	},
	{ id: "close-date", header: "Close date", width: "w-[14%]" },
	{
		id: "owner",
		header: "Owner",
		width: "w-[14%] @max-md/simple-table:w-auto",
	},
];

export function CompanySheet({ companyId }: { companyId: string }) {
	const agentOn = useAgentEnabled();
	const integrated = useIntegratedWorkspace();
	const trpc = useTRPC();
	const {
		tab,
		setTab,
		form: adding,
		setForm: setAdding,
	} = useRecordSheetView("overview");

	const query = useQuery({
		...trpc.companies.byId.queryOptions({ id: companyId }),
		refetchInterval: (current) => {
			const record = current.state.data;
			return record && isEnriching(record.enrichmentStatus, record.queued)
				? ENRICHMENT_POLL_MS
				: false;
		},
	});

	const company = query.data;

	const location = company
		? [company.city, company.stateCode, company.country]
				.filter(Boolean)
				.join(", ")
		: null;

	const tabs: RecordSheetTab[] = [
		{
			value: "overview",
			label: "Overview",
			content: company ? <CompanyOverview company={company} /> : null,
		},
		{
			value: "contacts",
			label: "Contacts",
			count: company ? customerContactCount(company) : undefined,
			fills: true,
			content: company ? (
				<CompanyContacts
					company={company}
					adding={adding === "contact"}
					onAdd={() => setAdding("contact")}
					onDone={() => setAdding(null)}
				/>
			) : null,
		},
		{
			value: "deals",
			label: "Deals",
			count: company?.deals.length,
			fills: true,
			content: company ? (
				<CompanyDeals
					company={company}
					adding={adding === "deal"}
					onAdd={() => setAdding("deal")}
					onDone={() => setAdding(null)}
				/>
			) : null,
		},
		{
			value: "activity",
			label: "Activity",
			fills: true,
			content: company ? <Timeline anchor={{ companyId: company.id }} /> : null,
		},
		{
			value: "work",
			label: "Projects and work",
			fills: true,
			content: company ? (
				<ExternalLinksPanel record={{ kind: "company", id: company.id }} />
			) : null,
		},
		{
			value: "agent",
			label: "Agent",
			fills: true,
			content: company ? (
				<AgentPanel record={{ kind: "company", id: company.id }} />
			) : null,
			keepMounted: true,
		},
	];

	return (
		<DetailSheetLoaded
			record={
				company
					? {
							kind: "company",
							id: company.id,
							label: company.name,
							detail: company.domain,
							iconUrl: company.iconUrl ?? company.logoUrl,
							iconDarkUrl: company.iconDarkUrl,
							iconTone: entityLogoTone.nullable().parse(company.iconTone),
							imageUrl: null,
						}
					: null
			}
		>
			<RecordSheetFrame
				kind="company"
				loading={query.isPending}
				error={query.isError}
				unavailable={
					query.error?.data?.code === "NOT_FOUND" ||
					query.error?.data?.code === "FORBIDDEN"
				}
				retrying={query.isFetching}
				onRetry={() => void query.refetch()}
				title={company?.name ?? "Customer"}
				media={
					company ? (
						<EntityLogo
							src={company.iconUrl ?? company.logoUrl}
							darkSrc={company.iconDarkUrl}
							tone={company.iconTone as EntityLogoTone | null | undefined}
							name={company.name}
							size="sm"
						/>
					) : null
				}
				pills={
					company ? (
						<>
							<MetaLine
								lead={
									<DomainLink
										domain={company.domain}
										website={company.website}
									/>
								}
								parts={[location, company.industry]}
							/>
							{!integrated && company.enrichmentStatus !== "COMPLETE" ? (
								<EnrichmentIndicator
									status={company.enrichmentStatus}
									queued={company.queued}
									title={company.enrichmentError}
								/>
							) : null}
						</>
					) : null
				}
				actions={
					company ? (
						<>
							{!integrated ? (
								<EnrichmentActions
									companyId={company.id}
									hasDomain={company.domain !== null}
								/>
							) : null}
							<RecordActions
								record={{ kind: "company", id: company.id }}
								name={company.name}
								consequence={companyConsequence(company)}
								archivedAt={company.archivedAt}
							/>
						</>
					) : null
				}
				rail={company ? <CompanyRail company={company} /> : null}
				tabs={agentOn ? tabs : tabs.filter((tab) => tab.value !== "agent")}
				tab={tab}
				onTabChange={setTab}
			/>
		</DetailSheetLoaded>
	);
}

function CompanyOverview({ company }: { company: Company }) {
	const {
		count: openDeals,
		totalCents: openValueCents,
		unconverted: openUncounted,
		nextClose: closing,
	} = company.openPipeline;
	return (
		<>
			<RecordSection label="Open pipeline value">
				<RecordFigure
					value={
						openValueCents === null
							? "No total yet"
							: formatMoney(openValueCents, company.reportingCurrency)
					}
				>
					<span>
						{openDeals === 0
							? "No open deals"
							: openDeals === 1
								? "1 open deal"
								: `${openDeals} open deals`}
					</span>
					{closing ? (
						<span>
							Next close <LocalDay date={closing} />
						</span>
					) : null}
					{openUncounted > 0 ? (
						<span>
							{openUncounted === 1
								? "1 deal has no rate and is left out"
								: `${openUncounted} deals have no rate and are left out`}
						</span>
					) : null}
				</RecordFigure>
			</RecordSection>

			{company.description ? (
				<DetailSheetSection title="About">
					<DetailSheetProse>{company.description}</DetailSheetProse>
				</DetailSheetSection>
			) : null}

			<WebsiteActivity companyId={company.id} />
		</>
	);
}

function CompanyRail({ company }: { company: Company }) {
	const trpc = useTRPC();
	const cache = useCrmCache();

	const users = useQuery(trpc.users.list.queryOptions());

	const update = useMutation(
		trpc.companies.update.mutationOptions({
			onSuccess: () => cache.company(company.id, { settle: "record" }),
			onError: (error) => toast.error(error.message),
		}),
	);

	const save = (data: Record<string, string | null>) =>
		update.mutate({ id: company.id, data });

	const saveFields = (fields: Record<string, FieldValueJson>) =>
		update.mutate({ id: company.id, data: { fields } });

	const isSaving = savingField(update);
	const isSavingField = savingValue(update);

	return (
		<>
			<DetailSheetSection title="Details" action={<FieldsCog kind="company" />}>
				<DetailSheetProperties columns={1}>
					<InlineField
						label="Name"
						value={company.name}
						saving={isSaving("name")}
						onSave={(name) => name && save({ name })}
					/>
					<InlineField
						label="Domain"
						value={company.domain}
						type="url"
						placeholder="stripe.com"
						saving={isSaving("domain")}
						onSave={(domain) => save({ domain })}
					/>
					<InlineField
						label="Website"
						value={company.website}
						type="url"
						placeholder="https://stripe.com"
						saving={isSaving("website")}
						onSave={(website) => save({ website })}
					/>
					<InlineField
						label="Phone"
						value={company.phone}
						type="tel"
						saving={isSaving("phone")}
						onSave={(phone) => save({ phone })}
					/>
					<InlineField
						label="Email"
						value={company.email}
						type="email"
						saving={isSaving("email")}
						onSave={(email) => save({ email })}
					/>
					<InlineField
						label="City"
						value={company.city}
						saving={isSaving("city")}
						onSave={(city) => save({ city })}
					/>
					<InlineField
						label="Country"
						value={company.country}
						saving={isSaving("country")}
						onSave={(country) => save({ country })}
					/>
					<InlineSelectField
						label="Owner"
						value={company.owner?.id ?? UNASSIGNED}
						options={[
							{ value: UNASSIGNED, label: "Unassigned" },
							...(users.data ?? []).map((user) => ({
								value: user.id,
								label: user.name,
							})),
						]}
						onSave={(ownerId) =>
							save({ ownerId: ownerId === UNASSIGNED ? null : ownerId })
						}
					/>
					<RecordFields
						fields={company.fields}
						saving={isSavingField}
						onSave={saveFields}
					/>
				</DetailSheetProperties>
			</DetailSheetSection>

			<DetailSheetPending
				fields={pendingFields(company)}
				running={isEnriching(company.enrichmentStatus, company.queued)}
			/>

			{hasCompanyLinks(company) ? (
				<DetailSheetSection title="Links">
					<CompanySocials company={company} />
				</DetailSheetSection>
			) : null}
		</>
	);
}

function CompanyContacts({
	company,
	adding,
	onAdd,
	onDone,
}: {
	company: Company;
	adding: boolean;
	onAdd: () => void;
	onDone: () => void;
}) {
	const [linking, setLinking] = useState(false);

	const form = adding ? (
		<QuickAddContact
			companyId={company.id}
			ownerId={company.owner?.id ?? null}
			onDone={onDone}
		/>
	) : linking ? (
		<LinkCustomerContact
			customerId={company.id}
			onDone={() => setLinking(false)}
		/>
	) : null;

	const linkButton = (
		<Button
			variant="ghost"
			size="sm"
			onClick={() => {
				onDone();
				setLinking(true);
			}}
		>
			<Icon icon={LinkIcon} data-icon="inline-start" />
			Link existing contact
		</Button>
	);

	if (customerContactCount(company) === 0) {
		return (
			<>
				{form}
				{adding || linking ? null : (
					<DetailSheetEmpty
						icon={UsersIcon}
						title="No contacts yet"
						description={`Everyone you talk to at ${company.name} lives here. Add the first person, or link someone who already serves another customer.`}
						action={
							<>
								<Button variant="outline" size="sm" onClick={onAdd}>
									<Icon icon={PlusIcon} data-icon="inline-start" />
									Add contact
								</Button>
								{linkButton}
							</>
						}
					/>
				)}
			</>
		);
	}

	return (
		<>
			{form}
			<CustomerContactSections customer={company} />
			<div className="flex flex-wrap gap-2 pt-2">
				<Button
					variant="ghost"
					size="sm"
					onClick={() => {
						setLinking(false);
						onAdd();
					}}
				>
					<Icon icon={PlusIcon} data-icon="inline-start" />
					Add contact
				</Button>
				{linkButton}
			</div>
		</>
	);
}

function CompanyDeals({
	company,
	adding,
	onAdd,
	onDone,
}: {
	company: Company;
	adding: boolean;
	onAdd: () => void;
	onDone: () => void;
}) {
	const openRecord = useOpenRecord();

	const form = adding ? (
		<QuickAddDeal
			companyId={company.id}
			companyName={company.name}
			ownerId={company.owner?.id ?? null}
			onDone={onDone}
		/>
	) : null;

	if (company.deals.length === 0) {
		return (
			<>
				{form}
				{adding ? null : (
					<DetailSheetEmpty
						icon={HandshakeIcon}
						title="No deals yet"
						description={`Nothing is being sold to ${company.name} right now. Open one and it joins the pipeline and the forecast.`}
						action={
							<Button variant="outline" size="sm" onClick={onAdd}>
								<Icon icon={PlusIcon} data-icon="inline-start" />
								New deal
							</Button>
						}
					/>
				)}
			</>
		);
	}

	return (
		<>
			{form}
			<SimpleTable
				variant="panel"
				scrollLabel="Related deals"
				columns={DEAL_COLUMNS}
			>
				{company.deals.map((deal) => (
					<SimpleTableRow
						key={deal.id}
						clickable
						onClick={() =>
							openRecord(
								{ kind: "deal", id: deal.id },
								company.deals.map((entry) => ({ kind: "deal", id: entry.id })),
							)
						}
					>
						<TableCell className="truncate py-2.5 pr-3 pl-0 font-medium">
							{deal.name}
						</TableCell>
						<TableCell className="px-3 py-2.5">
							<DealStageMenu dealId={deal.id} stage={deal.stage} />
						</TableCell>
						<TableCell className="px-3 py-2.5 text-right">
							<DealAmount
								amountCents={deal.amountCents}
								currency={deal.currency}
							/>
						</TableCell>
						<TableCell className="px-3 py-2.5 text-muted-foreground">
							{deal.expectedCloseDate ? (
								<LocalDay date={deal.expectedCloseDate} />
							) : (
								<EmptyCellValue />
							)}
						</TableCell>
						<TableCell className="px-3 py-2.5">
							<OwnerCell owner={deal.owner} />
						</TableCell>
					</SimpleTableRow>
				))}

				<AddRow
					label="New deal"
					columns={DEAL_COLUMNS.length}
					onClick={onAdd}
				/>
			</SimpleTable>
		</>
	);
}
