import {
	ActivityType,
	type Db,
	type Prisma,
	Prisma as PrismaNamespace,
	type StageOutcome,
} from "@crm/db";
import { normalizeCurrency } from "@crm/db/currency";
import type { FieldDefinitionWithOptions } from "@crm/db/fields";
import {
	CLOSED_STAGE_WHERE,
	DEFAULT_PIPELINE_ID,
	isClosedOutcome,
	isLosingOutcome,
	OPEN_STAGE_WHERE,
	STAGE_SELECT,
} from "@crm/db/pipeline";
import {
	BadRequestException,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common";
import { AgentTriggerService } from "../agent/agent-trigger.service";
import { ARCHIVE } from "../archive/archive-config";
import {
	ActivityStampService,
	type StampTargets,
} from "../crm/activity-stamp.service";
import { type BulkResult, requireOwner, runBulk } from "../crm/bulk";
import {
	assertRevision,
	assertSameRevision,
	revisionOf,
} from "../crm/revision";
import {
	blankToNull,
	decimalFromCents,
	fromCents,
	toCents,
} from "../crm/values";
import { ConversionService } from "../currency/conversion.service";
import { InjectDatabase } from "../database/database.constants";
import { FieldsService } from "../fields/fields.service";
import {
	archivedFilter,
	countsByKey,
	FACET_UNASSIGNED,
	type ListResult,
	type OrderByColumns,
	ownerFilter,
	paginate,
	resolveOrderBy,
} from "../trpc/list-input";
import type {
	ClosingWindow,
	DealAttachContactInput,
	DealBulkOwnerInput,
	DealBulkStageInput,
	DealContactRoleInput,
	DealCreateInput,
	DealDetachContactInput,
	DealListInput,
	DealListResult,
	DealUpdateInput,
	SetStageInput,
} from "./deals.contracts";
import { CLOSING_WINDOWS } from "./deals.contracts";

const OWNER_SELECT = {
	id: true,
	name: true,
	email: true,
	image: true,
} as const;

const COMPANY_SELECT = {
	id: true,
	name: true,
	domain: true,
	iconUrl: true,
	iconDarkUrl: true,
	iconTone: true,
	logoUrl: true,
} as const;

const CONTACT_SELECT = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	title: true,
	imageUrl: true,
} as const;

const SORTABLE: OrderByColumns<Prisma.DealOrderByWithRelationInput[]> = {
	name: (dir) => [{ name: dir }],
	company: (dir) => [{ company: { name: dir } }, { name: "asc" }],
	stage: (dir) => [
		{ stage: { pipeline: { position: dir } } },
		{ stage: { position: dir } },
		{ expectedCloseDate: "asc" },
	],
	amount: (dir) => [{ baseAmount: { sort: dir, nulls: "last" } }],
	expectedCloseDate: (dir) => [{ expectedCloseDate: dir }],
	createdAt: (dir) => [{ createdAt: dir }],
	owner: (dir) => [{ owner: { name: dir } }, { name: "asc" }],
	lastActivity: (dir) => [{ lastActivityAt: { sort: dir, nulls: "last" } }],
	archivedAt: (dir) => [{ archivedAt: { sort: dir, nulls: "last" } }],
};

@Injectable()
export class DealsService {
	private readonly logger = new Logger(DealsService.name);

	constructor(
		@InjectDatabase() private readonly db: Db,
		private readonly agent: AgentTriggerService,
		private readonly stamp: ActivityStampService,
		private readonly conversion: ConversionService,
		private readonly fields: FieldsService,
	) {}

	async list(input: DealListInput) {
		const filterableFields = await this.fields.filterableFieldsFor("DEAL");
		const where = this.buildWhere(input, filterableFields);
		const { skip, take } = paginate(input);

		const openWhere = { AND: [where, OPEN_STAGE_WHERE] };
		const base = await this.conversion.reportingCurrency();

		const [rows, total, facetCounts, openValue, unconverted] =
			await Promise.all([
				this.db.deal.findMany({
					where,
					skip,
					take,
					orderBy: resolveOrderBy(input, SORTABLE, [{ createdAt: "desc" }]),
					select: {
						id: true,
						name: true,
						stage: { select: STAGE_SELECT },
						amount: true,
						currency: true,
						baseAmount: true,
						expectedCloseDate: true,
						closedAt: true,
						company: { select: COMPANY_SELECT },
						owner: { select: OWNER_SELECT },
						lastActivityAt: true,
						createdAt: true,
						archivedAt: true,
					},
				}),
				this.db.deal.count({ where }),
				this.facetCounts(input, filterableFields),
				this.db.deal.aggregate({
					where: { AND: [openWhere, this.conversion.countedWhere(base)] },
					_sum: { baseAmount: true },
				}),
				this.conversion.unconverted(openWhere),
			]);

		const tableFields = await this.fields.tableValuesFor(
			"DEAL",
			rows.map((row) => row.id),
		);

		return {
			rows: rows.map(
				({
					amount,
					baseAmount,
					expectedCloseDate,
					closedAt,
					lastActivityAt,
					createdAt,
					archivedAt,
					...row
				}) => ({
					...row,
					amountCents: toCents(amount),
					baseAmountCents: toCents(baseAmount),
					expectedCloseDate: expectedCloseDate?.toISOString() ?? null,
					closedAt: closedAt?.toISOString() ?? null,
					lastActivityAt: lastActivityAt?.toISOString() ?? null,
					createdAt: createdAt.toISOString(),
					archivedAt: archivedAt?.toISOString() ?? null,
					fields: tableFields.get(row.id) ?? {},
				}),
			),
			total,
			facetCounts,
			...createdRangeEcho(input),
			openValueCents: toCents(openValue._sum.baseAmount),
			reportingCurrency: base,
			unconverted,
		} satisfies ListResult<unknown> & {
			openValueCents: number | null;
			reportingCurrency: string;
			unconverted: { count: number; currencies: string[] };
		};
	}

	async byId(id: string) {
		const reportingCurrency = await this.conversion.reportingCurrency();
		const deal = await this.db.deal.findUnique({
			where: { id },
			select: {
				id: true,
				updatedAt: true,
				name: true,
				description: true,
				stage: { select: STAGE_SELECT },
				stageChangedAt: true,
				amount: true,
				currency: true,
				baseAmount: true,
				baseCurrency: true,
				fxRate: true,
				fxRateAt: true,
				expectedCloseDate: true,
				closedAt: true,
				closedReason: true,
				createdAt: true,
				archivedAt: true,
				company: { select: { ...COMPANY_SELECT, industry: true } },
				owner: { select: OWNER_SELECT },
				contacts: {
					select: { role: true, contact: { select: CONTACT_SELECT } },
					orderBy: { contact: { firstName: "asc" } },
				},
			},
		});

		if (!deal) {
			throw new NotFoundException(`No deal with id ${id}.`);
		}

		const {
			contacts,
			amount,
			baseAmount,
			baseCurrency,
			fxRate,
			fxRateAt,
			archivedAt,
			updatedAt,
			...rest
		} = deal;

		return {
			...rest,
			revision: revisionOf(updatedAt),
			fields: await this.fields.valuesFor("DEAL", id),
			amountCents: toCents(amount),
			baseAmountCents:
				baseCurrency === reportingCurrency ? toCents(baseAmount) : null,
			reportingCurrency,
			fxRate:
				baseCurrency === reportingCurrency
					? (fxRate?.toNumber() ?? null)
					: null,
			fxRateAt:
				baseCurrency === reportingCurrency
					? (fxRateAt?.toISOString() ?? null)
					: null,
			stageChangedAt: deal.stageChangedAt.toISOString(),
			expectedCloseDate: deal.expectedCloseDate?.toISOString() ?? null,
			closedAt: deal.closedAt?.toISOString() ?? null,
			createdAt: deal.createdAt.toISOString(),
			archivedAt: archivedAt?.toISOString() ?? null,
			contacts: contacts.map(({ role, contact }) => ({ ...contact, role })),
		};
	}

	async create(input: DealCreateInput) {
		const now = new Date();

		const currency = normalizeCurrency(
			input.currency ?? (await this.conversion.reportingCurrency()),
		);
		const fx = await this.conversion.dealFields(
			decimalFromCents(input.amountCents),
			currency,
		);

		try {
			const deal = await this.agent.withCrmEvents(async (tx, emit) => {
				const stage = await this.entryStage(tx, input.stageId);
				const closed = isClosedOutcome(stage.outcome);
				const created = await tx.deal.create({
					data: {
						name: input.name.trim(),
						companyId: input.companyId,
						ownerId: input.ownerId,
						stageId: stage.id,
						stageChangedAt: now,
						closedAt: closed ? now : null,
						amount: fromCents(input.amountCents),
						currency,
						...fx,
						expectedCloseDate: parseDate(input.expectedCloseDate),
					},
					select: {
						id: true,
						name: true,
						companyId: true,
						stageId: true,
						revision: true,
					},
				});
				await emit({
					type: "deal.created",
					record: { kind: "deal", id: created.id },
					occurredAt: now,
					data: {
						companyId: created.companyId,
						revision: created.revision,
						stageId: stage.id,
						pipelineId: stage.pipelineId,
						outcome: stage.outcome,
					},
				});
				if (closed) {
					await emit({
						type: "deal.closed",
						record: { kind: "deal", id: created.id },
						occurredAt: now,
						data: {
							companyId: created.companyId,
							from: null,
							to: stage.id,
							pipelineId: stage.pipelineId,
							outcome: stage.outcome,
						},
					});
				}
				return created;
			});

			this.logger.log({
				message: "Deal created",
				dealId: deal.id,
				stageId: deal.stageId,
			});

			void this.fields.queueBackfillForNewRecord("DEAL", deal.id);

			return { id: deal.id, name: deal.name, companyId: deal.companyId };
		} catch (error) {
			throw this.translateRelations(error);
		}
	}

	async update(id: string, input: DealUpdateInput, expected?: string) {
		const data: Prisma.DealUpdateInput = {};

		if (input.name !== undefined) data.name = input.name.trim();
		if (input.description !== undefined) {
			data.description =
				input.description === null ? null : blankToNull(input.description);
		}
		if (input.companyId !== undefined) {
			data.company = { connect: { id: input.companyId } };
		}
		if (input.ownerId !== undefined) {
			data.owner = { connect: { id: input.ownerId } };
		}
		if (input.amountCents !== undefined) {
			data.amount = fromCents(input.amountCents);
		}
		if (input.currency !== undefined) {
			data.currency = normalizeCurrency(input.currency);
		}
		if (input.expectedCloseDate !== undefined) {
			data.expectedCloseDate = parseDate(input.expectedCloseDate);
		}

		if (input.amountCents !== undefined || input.currency !== undefined) {
			const current = await this.db.deal.findUnique({
				where: { id },
				select: { amount: true, currency: true },
			});

			if (!current) {
				throw new NotFoundException(`No deal with id ${id}.`);
			}

			const amount =
				input.amountCents !== undefined
					? decimalFromCents(input.amountCents)
					: current.amount;
			const currency =
				input.currency !== undefined
					? normalizeCurrency(input.currency)
					: normalizeCurrency(current.currency);

			Object.assign(data, await this.conversion.dealFields(amount, currency));
		}

		try {
			return await this.db.$transaction(async (tx) => {
				await assertRevision(tx, "deal", id, expected);
				if (input.fields) {
					await this.fields.applyValues(tx, "DEAL", id, input.fields);
				}

				return tx.deal.update({
					where: { id },
					data,
					select: { id: true, name: true },
				});
			});
		} catch (error) {
			throw this.translate(error, id);
		}
	}

	async archive(id: string): Promise<{ id: string; name: string }> {
		try {
			const deal = await this.db.deal.update({
				where: { id },
				data: { archivedAt: new Date() },
				select: { name: true },
			});

			this.logger.log({ message: "Deal archived", dealId: id });

			return { id, name: deal.name };
		} catch (error) {
			throw this.translate(error, id);
		}
	}

	async restore(id: string): Promise<{ id: string; name: string }> {
		try {
			const deal = await this.db.deal.update({
				where: { id },
				data: { archivedAt: null },
				select: { name: true },
			});

			this.logger.log({ message: "Deal restored", dealId: id });

			return { id, name: deal.name };
		} catch (error) {
			throw this.translate(error, id);
		}
	}

	async purge(id: string): Promise<{ id: string; name: string }>;
	async purge(
		id: string,
		guard: { archivedBefore: Date },
	): Promise<{ id: string; name: string } | null>;
	async purge(
		id: string,
		guard?: { archivedBefore: Date },
	): Promise<{ id: string; name: string } | null> {
		let deleted: { targets: StampTargets; name: string } | null;

		try {
			deleted = await this.db.$transaction(async (tx) => {
				const [row] = await tx.$queryRaw<Array<{ archivedAt: Date | null }>>`
					SELECT "archivedAt" FROM deal WHERE id = ${id} FOR UPDATE
				`;

				if (!row) {
					if (guard) return null;
					throw new NotFoundException(`No deal with id ${id}.`);
				}
				if (
					guard &&
					(!row.archivedAt || row.archivedAt > guard.archivedBefore)
				) {
					return null;
				}

				const targets = await this.stamp.targetsOf({ dealId: id }, tx);
				await tx.agentTask.deleteMany({ where: { dealId: id } });

				const deal = await tx.deal.delete({
					where: { id },
					select: { name: true },
				});

				return { targets, name: deal.name };
			});
		} catch (error) {
			throw this.translate(error, id);
		}

		if (!deleted) return null;

		await this.stamp.recomputeAfterDelete(deleted.targets, { dealId: id });

		this.logger.log({
			message: "Deal purged",
			dealId: id,
			name: deleted.name,
		});

		return { id, name: deleted.name };
	}

	async purgeExpired(before: Date): Promise<BulkResult> {
		const expired = await this.db.deal.findMany({
			where: { archivedAt: { lte: before } },
			select: { id: true },
			take: ARCHIVE.prune.maxBatch,
		});

		return runBulk(
			expired.map((row) => row.id),
			(id) => this.purge(id, { archivedBefore: before }),
		);
	}

	async setStage(input: SetStageInput, actingUserId: string) {
		const closedReason = input.closedReason?.trim();
		const transition = await this.agent.withCrmEvents(async (tx, emit) => {
			const [locked] = await tx.$queryRaw<
				Array<{
					id: string;
					stageId: string;
					companyId: string;
					updatedAt: Date;
				}>
			>`
				SELECT id, "stageId", "companyId", "updatedAt"
				FROM deal
				WHERE id = ${input.id}
				FOR UPDATE
			`;

			if (!locked) {
				throw new NotFoundException(`No deal with id ${input.id}.`);
			}
			assertSameRevision("deal", locked.updatedAt, input.expectedRevision);
			const current = await tx.pipelineStage.findUniqueOrThrow({
				where: { id: locked.stageId },
				select: { outcome: true },
			});
			const deal: typeof locked & { outcome: StageOutcome } = {
				...locked,
				outcome: current.outcome,
			};

			if (deal.stageId === input.stageId) {
				const stage = await tx.pipelineStage.findUniqueOrThrow({
					where: { id: deal.stageId },
					select: STAGE_SELECT,
				});
				return {
					changed: false as const,
					deal,
					updated: { id: deal.id, stage },
					now: null,
				};
			}

			const stage = await tx.pipelineStage.findUnique({
				where: { id: input.stageId },
				select: { ...STAGE_SELECT, archivedAt: true },
			});
			if (!stage) {
				throw new NotFoundException(`No stage with id ${input.stageId}.`);
			}
			if (stage.archivedAt) {
				throw new BadRequestException(
					"That stage is archived. Choose a stage that is still in use.",
				);
			}
			if (isLosingOutcome(stage.outcome) && !closedReason) {
				throw new BadRequestException(
					"Say why it was lost. A closed-lost deal with no reason teaches nobody anything.",
				);
			}

			const closed = isClosedOutcome(stage.outcome);
			const wasClosed = isClosedOutcome(deal.outcome);
			const now = new Date();
			const updated = await tx.deal.update({
				where: { id: input.id },
				data: {
					stageId: stage.id,
					stageChangedAt: now,
					closedAt: closed ? now : null,
					closedReason: closed ? (closedReason ?? null) : null,
					revision: { increment: 1 },
				},
				select: {
					id: true,
					revision: true,
					stage: { select: STAGE_SELECT },
				},
			});
			await tx.activity.create({
				data: {
					type: ActivityType.STAGE_CHANGE,
					subject: "Stage changed",
					body: closedReason ?? null,
					occurredAt: now,
					companyId: deal.companyId,
					dealId: deal.id,
					createdById: actingUserId,
					meta: { from: deal.stageId, to: stage.id },
				},
			});
			const change = {
				companyId: deal.companyId,
				revision: updated.revision,
				from: deal.stageId,
				to: stage.id,
				pipelineId: stage.pipelineId,
				outcome: stage.outcome,
			};
			await emit({
				type: "deal.stage.changed",
				record: { kind: "deal", id: deal.id },
				occurredAt: now,
				data: change,
			});
			if (!wasClosed && closed) {
				await emit({
					type: "deal.closed",
					record: { kind: "deal", id: deal.id },
					occurredAt: now,
					data: change,
				});
			}
			if (wasClosed && !closed) {
				await emit({
					type: "deal.opened",
					record: { kind: "deal", id: deal.id },
					occurredAt: now,
					data: change,
				});
			}

			return { changed: true as const, deal, updated, now };
		});

		if (!transition.changed) {
			return { ...transition.updated, changed: false };
		}

		const { deal, updated, now } = transition;

		await this.stamp.touch({ companyId: deal.companyId, dealId: deal.id }, now);

		this.logger.log({
			message: "Deal stage changed",
			dealId: deal.id,
			from: deal.stageId,
			to: updated.stage.id,
		});

		return { ...updated, changed: true };
	}

	private async entryStage(
		tx: Prisma.TransactionClient,
		stageId: string | undefined,
	) {
		if (stageId) {
			const chosen = await tx.pipelineStage.findUnique({
				where: { id: stageId },
				select: { ...STAGE_SELECT, archivedAt: true },
			});
			if (!chosen) throw new NotFoundException(`No stage with id ${stageId}.`);
			if (chosen.archivedAt) {
				throw new BadRequestException(
					"That stage is archived. Choose a stage that is still in use.",
				);
			}
			return chosen;
		}
		const first = await tx.pipelineStage.findFirst({
			where: {
				pipelineId: DEFAULT_PIPELINE_ID,
				outcome: "OPEN",
				archivedAt: null,
			},
			orderBy: { position: "asc" },
			select: STAGE_SELECT,
		});
		if (!first) {
			throw new BadRequestException(
				"The default pipeline has no open stage. Add one in Settings → Pipelines.",
			);
		}
		return first;
	}

	async contactOptions(dealId: string) {
		const deal = await this.db.deal.findUnique({
			where: { id: dealId },
			select: { companyId: true, contacts: { select: { contactId: true } } },
		});

		if (!deal) {
			throw new NotFoundException(`No deal with id ${dealId}.`);
		}

		return this.db.contact.findMany({
			where: {
				companyId: deal.companyId,
				id: { notIn: deal.contacts.map((row) => row.contactId) },
			},
			select: CONTACT_SELECT,
			orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
			take: 100,
		});
	}

	async attachContact(input: DealAttachContactInput) {
		const company = await this.companyOf(input.dealId);
		const contact = await this.db.contact.findUnique({
			where: { id: input.contactId },
			select: { companyId: true },
		});

		if (!contact) {
			throw new NotFoundException(`No contact with id ${input.contactId}.`);
		}

		if (contact.companyId !== company.id) {
			throw new BadRequestException(
				`That contact does not work at ${company.name}.`,
			);
		}

		const role = roleOrNull(input.role ?? null);

		await this.db.dealContact.upsert({
			where: {
				dealId_contactId: {
					dealId: input.dealId,
					contactId: input.contactId,
				},
			},
			create: { dealId: input.dealId, contactId: input.contactId, role },
			update: role === null ? {} : { role },
		});

		this.logger.log({
			message: "Contact attached to deal",
			dealId: input.dealId,
			contactId: input.contactId,
		});

		return { dealId: input.dealId, contactId: input.contactId };
	}

	async detachContact(input: DealDetachContactInput) {
		const { count } = await this.db.dealContact.deleteMany({
			where: { dealId: input.dealId, contactId: input.contactId },
		});

		if (count === 0) {
			throw new NotFoundException("That contact is not on this deal.");
		}

		this.logger.log({
			message: "Contact detached from deal",
			dealId: input.dealId,
			contactId: input.contactId,
		});

		return { dealId: input.dealId, contactId: input.contactId };
	}

	async setContactRole(input: DealContactRoleInput) {
		const role = roleOrNull(input.role);

		const { count } = await this.db.dealContact.updateMany({
			where: { dealId: input.dealId, contactId: input.contactId },
			data: { role },
		});

		if (count === 0) {
			throw new NotFoundException("That contact is not on this deal.");
		}

		return { dealId: input.dealId, contactId: input.contactId, role };
	}

	async bulkAssignOwner(input: DealBulkOwnerInput): Promise<BulkResult> {
		await requireOwner(this.db, input.ownerId);

		const ids = [...new Set(input.ids)];
		const { count } = await this.db.deal.updateMany({
			where: { id: { in: ids } },
			data: { ownerId: input.ownerId },
		});

		this.logger.log({
			message: "Deals reassigned",
			count,
			ownerId: input.ownerId,
		});

		return {
			requested: ids.length,
			succeeded: count,
			skipped: 0,
			failed: ids.length - count,
			message: null,
		};
	}

	async bulkSetStage(
		input: DealBulkStageInput,
		actingUserId: string,
	): Promise<BulkResult> {
		const closedReason = input.closedReason?.trim();
		const stage = await this.db.pipelineStage.findUnique({
			where: { id: input.stageId },
			select: { outcome: true },
		});
		if (!stage) {
			throw new NotFoundException(`No stage with id ${input.stageId}.`);
		}

		if (isLosingOutcome(stage.outcome) && !closedReason) {
			throw new BadRequestException(
				"Say why they were lost. A closed-lost deal with no reason teaches nobody anything.",
			);
		}

		return runBulk(input.ids, (id) =>
			this.setStage({ id, stageId: input.stageId, closedReason }, actingUserId),
		);
	}

	async bulkArchive(ids: string[]): Promise<BulkResult> {
		return runBulk(ids, (id) => this.archive(id));
	}

	async bulkRestore(ids: string[]): Promise<BulkResult> {
		return runBulk(ids, (id) => this.restore(id));
	}

	async bulkPurge(ids: string[]): Promise<BulkResult> {
		return runBulk(ids, (id) => this.purge(id));
	}

	private async companyOf(dealId: string) {
		const deal = await this.db.deal.findUnique({
			where: { id: dealId },
			select: { company: { select: { id: true, name: true } } },
		});

		if (!deal) {
			throw new NotFoundException(`No deal with id ${dealId}.`);
		}

		return deal.company;
	}

	private searchFilter(q: string): Prisma.DealWhereInput {
		const term = q.trim();
		if (!term) return {};

		return {
			OR: [
				{ name: { contains: term, mode: "insensitive" } },
				{ company: { name: { contains: term, mode: "insensitive" } } },
			],
		};
	}

	private buildWhere(
		input: DealListInput,
		filterableFields: FieldDefinitionWithOptions[],
	): Prisma.DealWhereInput {
		const and: Prisma.DealWhereInput[] = [
			this.searchFilter(input.q),
			archivedFilter(input.archived),
			createdFilter(input),
			...this.fields.fieldFilters(filterableFields, input.fields),
		];

		const owner = ownerFilter<Prisma.DealWhereInput>(input.owner);
		if (owner) and.push(owner);

		if (input.status === "open") {
			and.push(OPEN_STAGE_WHERE);
		} else if (input.status === "closed") {
			and.push(CLOSED_STAGE_WHERE);
		}

		if (input.stage.length > 0) {
			and.push({ stageId: { in: input.stage } });
		}

		if (input.company.length > 0) {
			and.push({ companyId: { in: input.company } });
		}

		if (input.closing.length > 0) {
			and.push({
				OR: input.closing.map((window) =>
					closingFilter(window as ClosingWindow),
				),
			});
		}

		return { AND: and };
	}

	private async facetCounts(
		input: DealListInput,
		filterableFields: FieldDefinitionWithOptions[],
	) {
		const where: Prisma.DealWhereInput = {
			AND: [
				this.searchFilter(input.q),
				archivedFilter(input.archived),
				createdFilter(input),
			],
		};

		const [
			owners,
			stages,
			openCount,
			closedCount,
			fieldFacets,
			...closingCounts
		] = await Promise.all([
			this.db.deal.groupBy({ by: ["ownerId"], where, _count: { _all: true } }),
			this.db.deal.groupBy({ by: ["stageId"], where, _count: { _all: true } }),
			this.db.deal.count({ where: { AND: [where, OPEN_STAGE_WHERE] } }),
			this.db.deal.count({ where: { AND: [where, CLOSED_STAGE_WHERE] } }),
			this.fields.filterFacetCounts("DEAL", where, filterableFields),
			...CLOSING_WINDOWS.map((window) =>
				this.db.deal.count({ where: { AND: [where, closingFilter(window)] } }),
			),
		]);

		const stageCounts = countsByKey(stages, "stageId");

		return {
			status: { open: openCount, closed: closedCount },
			owner: countsByKey(owners, "ownerId", FACET_UNASSIGNED),
			stage: stageCounts,
			closing: Object.fromEntries(
				CLOSING_WINDOWS.map((window, index) => [
					window,
					closingCounts[index] ?? 0,
				]),
			),
			...Object.fromEntries(
				Object.entries(fieldFacets).map(([key, counts]) => [
					`field:${key}`,
					counts,
				]),
			),
		};
	}

	private translate(cause: unknown, id: string): never {
		if (
			cause instanceof PrismaNamespace.PrismaClientKnownRequestError &&
			cause.code === "P2025"
		) {
			throw new NotFoundException(`No deal with id ${id}.`);
		}
		return this.translateRelations(cause);
	}

	private translateRelations(cause: unknown): never {
		if (
			cause instanceof PrismaNamespace.PrismaClientKnownRequestError &&
			(cause.code === "P2003" || cause.code === "P2025")
		) {
			throw new BadRequestException(
				"That company or owner does not exist any more.",
			);
		}
		throw cause;
	}
}

function closingFilter(window: ClosingWindow): Prisma.DealWhereInput {
	const now = new Date();
	const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
	const startOfMonthAfter = new Date(now.getFullYear(), now.getMonth() + 2, 1);

	switch (window) {
		case "overdue":
			return {
				expectedCloseDate: { lt: now },
				...OPEN_STAGE_WHERE,
			};
		case "this-month":
			return {
				expectedCloseDate: { gte: startOfMonth, lt: startOfNextMonth },
			};
		case "next-month":
			return {
				expectedCloseDate: { gte: startOfNextMonth, lt: startOfMonthAfter },
			};
		case "later":
			return { expectedCloseDate: { gte: startOfMonthAfter } };
		case "none":
			return { expectedCloseDate: null };
	}
}

function roleOrNull(value: string | null): string | null {
	return value === null ? null : blankToNull(value);
}

function parseDate(value: string | null | undefined): Date | null {
	if (value === null || value === undefined || value === "") return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) {
		throw new BadRequestException(`"${value}" is not a date.`);
	}
	return date;
}

/** The created range as a filter (`createdFrom` inclusive, `createdTo` exclusive); none without one. */
function createdFilter(
	input: Pick<DealListInput, "createdFrom" | "createdTo">,
): Prisma.DealWhereInput {
	const createdAt: Prisma.DateTimeFilter = {};
	if (input.createdFrom !== undefined)
		createdAt.gte = new Date(input.createdFrom);
	if (input.createdTo !== undefined) createdAt.lt = new Date(input.createdTo);
	return input.createdFrom === undefined && input.createdTo === undefined
		? {}
		: { createdAt };
}

/** The range applied, as normalized instants, echoed only when one was asked for. */
function createdRangeEcho(
	input: Pick<DealListInput, "createdFrom" | "createdTo">,
): Pick<DealListResult, "createdRange"> {
	if (input.createdFrom === undefined && input.createdTo === undefined)
		return {};
	const iso = (value: string | undefined) =>
		value === undefined ? null : new Date(value).toISOString();
	return {
		createdRange: { from: iso(input.createdFrom), to: iso(input.createdTo) },
	};
}
