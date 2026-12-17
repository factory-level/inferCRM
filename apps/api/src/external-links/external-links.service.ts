import {
	type Db,
	type ExternalLinkModel as ExternalLinkRow,
	Prisma as PrismaNamespace,
} from "@crm/db";
import {
	ConflictException,
	ForbiddenException,
	Injectable,
	Logger,
	NotFoundException,
	ServiceUnavailableException,
} from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import {
	canonicalReferenceId,
	EXTERNAL_LINK_SYSTEM,
	type ExternalLink,
	type ExternalLinkCreateInput,
	type ExternalLinkList,
	type ExternalLinkListInput,
	type ExternalLinkObjectType,
	inferopsRemoveAnswer,
	inferopsResolveAnswer,
	type VisibleExternalLink,
} from "./external-links.contracts";
import {
	type InferopsCaller,
	type InferopsClient,
	InjectInferopsClient,
} from "./inferops-client";

const REFUSED_BY_INFEROPS = new Set([403, 404]);

const RESOLVE_BATCH = 8;

const KEPT_BECAUSE = {
	absent:
		"InferOps has no such reference that you can see. The link was not removed here.",
	"other-instance":
		"The reference belongs to another InferOps instance. The link was not removed here.",
} as const;

type Resolution =
	| { state: "visible"; link: VisibleExternalLink }
	| { state: "hidden" }
	| { state: "unavailable" };

@Injectable()
export class ExternalLinksService {
	private readonly logger = new Logger(ExternalLinksService.name);

	constructor(
		@InjectDatabase() private readonly db: Db,
		@InjectInferopsClient() private readonly inferops: InferopsClient,
	) {}

	async create(
		caller: InferopsCaller,
		raw: ExternalLinkCreateInput,
	): Promise<{ externalLink: ExternalLink; created: boolean }> {
		await this.requireService(caller);
		const input = {
			...raw,
			referenceId: canonicalReferenceId(raw.referenceId),
		};

		if (!(await this.recordExists(input.objectType, input.objectId))) {
			throw new NotFoundException(
				`No ${input.objectType} with id ${input.objectId}.`,
			);
		}

		const outcome = await this.db.$transaction(async (tx) => {
			await this.lockReference(tx, input.referenceId);
			const removal = await tx.externalLinkRemoval.findUnique({
				where: { referenceId: input.referenceId },
			});
			if (removal) return { kind: "removed" as const };
			const existing = await tx.externalLink.findUnique({
				where: { referenceId: input.referenceId },
			});
			if (existing)
				return { kind: "row" as const, row: existing, created: false };
			const row = await tx.externalLink.create({
				data: {
					objectType: input.objectType,
					objectId: input.objectId,
					system: EXTERNAL_LINK_SYSTEM,
					referenceId: input.referenceId,
					subjectKind: input.subjectKind,
					subjectId: input.subjectId,
					address: input.address,
				},
			});
			return { kind: "row" as const, row, created: true };
		});

		if (outcome.kind === "removed") {
			throw new ConflictException(
				"InferOps removed this reference. The link is not created again.",
			);
		}
		if (outcome.created) {
			this.logger.log({
				message: "External link created",
				referenceId: outcome.row.referenceId,
				objectType: outcome.row.objectType,
				objectId: outcome.row.objectId,
				subjectKind: outcome.row.subjectKind,
				userId: caller.userId,
			});
		}
		return {
			externalLink: this.serialize(outcome.row),
			created: outcome.created,
		};
	}

	async removeReference(
		caller: InferopsCaller,
		rawReferenceId: string,
	): Promise<{ removed: boolean }> {
		await this.requireService(caller);
		const referenceId = canonicalReferenceId(rawReferenceId);
		const row = await this.db.$transaction(async (tx) => {
			await this.lockReference(tx, referenceId);
			await tx.externalLinkRemoval.upsert({
				where: { referenceId },
				create: { referenceId },
				update: {},
			});
			const found = await tx.externalLink.findUnique({
				where: { referenceId },
			});
			if (found) await tx.externalLink.delete({ where: { referenceId } });
			return found;
		});
		if (row) this.logRemoved(row, caller.userId, "none");
		return { removed: row !== null };
	}

	async list(
		person: InferopsCaller,
		input: ExternalLinkListInput,
	): Promise<ExternalLinkList> {
		const rows = await this.db.externalLink.findMany({
			where: { objectType: input.objectType, objectId: input.objectId },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		});
		const resolutions: Resolution[] = [];
		for (let i = 0; i < rows.length; i += RESOLVE_BATCH) {
			resolutions.push(
				...(await Promise.all(
					rows
						.slice(i, i + RESOLVE_BATCH)
						.map((row) => this.resolveFor(person, row)),
				)),
			);
		}
		const links: VisibleExternalLink[] = [];
		let hidden = 0;
		let unavailable = 0;
		for (const resolution of resolutions) {
			if (resolution.state === "visible") links.push(resolution.link);
			else if (resolution.state === "hidden") hidden += 1;
			else unavailable += 1;
		}
		return { links, hidden, unavailable };
	}

	async remove(
		person: InferopsCaller,
		rawReferenceId: string,
	): Promise<{ removed: boolean }> {
		const referenceId = canonicalReferenceId(rawReferenceId);
		const link = await this.db.externalLink.findUnique({
			where: { referenceId },
			select: { id: true },
		});
		if (!link) {
			throw new NotFoundException("This link is already gone.");
		}

		const response = await this.callInferops(
			person,
			`/project/references/${encodeURIComponent(referenceId)}/remove`,
			{
				method: "POST",
				headers: { "content-type": "application/json" },
				body: "{}",
			},
			"InferOps can't be reached. The link was not removed.",
		);
		if (!response) {
			throw new ServiceUnavailableException(
				"InferOps is not connected to this CRM. Nothing was changed.",
			);
		}

		if (REFUSED_BY_INFEROPS.has(response.status)) {
			throw new ForbiddenException("You can't remove this link in InferOps.");
		}
		if (!response.ok) {
			throw new ServiceUnavailableException(
				`InferOps refused the removal (${response.status}). The link was not removed.`,
			);
		}

		const answer = inferopsRemoveAnswer.safeParse(
			await response.json().catch(() => null),
		);
		if (!answer.success) {
			throw new ServiceUnavailableException(
				"InferOps answered in a shape the CRM can't read. The link was not removed here.",
			);
		}
		const { outcome, backLink } = answer.data;
		if (outcome === "absent" || outcome === "other-instance") {
			throw new ConflictException(KEPT_BECAUSE[outcome]);
		}

		const row = await this.db.$transaction(async (tx) => {
			await this.lockReference(tx, referenceId);
			await tx.externalLinkRemoval.upsert({
				where: { referenceId },
				create: { referenceId },
				update: {},
			});
			const found = await tx.externalLink.findUnique({
				where: { referenceId },
			});
			if (found) await tx.externalLink.delete({ where: { referenceId } });
			return found;
		});
		if (row) this.logRemoved(row, person.userId, backLink);
		return { removed: true };
	}

	private async resolveFor(
		person: InferopsCaller,
		row: ExternalLinkRow,
	): Promise<Resolution> {
		const query = new URLSearchParams({
			address: row.address,
			destination: "page",
		});
		let response: Response | null;
		try {
			response = await this.inferops.requestAs(
				person,
				`/resources/resolve?${query.toString()}`,
				{ method: "GET" },
			);
		} catch (error) {
			this.logger.warn({
				message: "InferOps request failed",
				path: "/resources/resolve",
				error: error instanceof Error ? error.message : String(error),
			});
			return { state: "unavailable" };
		}
		if (!response) return { state: "unavailable" };
		if (REFUSED_BY_INFEROPS.has(response.status)) return { state: "hidden" };
		if (!response.ok) return { state: "unavailable" };
		const answer = inferopsResolveAnswer.safeParse(
			await response.json().catch(() => null),
		);
		if (!answer.success) return { state: "unavailable" };
		return {
			state: "visible",
			link: {
				referenceId: row.referenceId,
				subjectKind: row.subjectKind,
				title: answer.data.descriptor.label,
				href: answer.data.href,
				createdAt: row.createdAt.toISOString(),
			},
		};
	}

	private async callInferops(
		person: InferopsCaller,
		path: string,
		init: RequestInit,
		unreachable: string,
	): Promise<Response | null> {
		let response: Response | null;
		try {
			response = await this.inferops.requestAs(person, path, init);
		} catch (error) {
			this.logger.warn({
				message: "InferOps request failed",
				path: path.split("?")[0],
				error: error instanceof Error ? error.message : String(error),
			});
			throw new ServiceUnavailableException(unreachable);
		}
		return response;
	}

	private async lockReference(
		tx: PrismaNamespace.TransactionClient,
		referenceId: string,
	): Promise<void> {
		await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`externalLink:${referenceId}`}, 0))`;
	}

	private logRemoved(row: ExternalLinkRow, userId: string, backLink: string) {
		this.logger.log({
			message: "External link removed",
			referenceId: row.referenceId,
			objectType: row.objectType,
			objectId: row.objectId,
			backLink,
			userId,
		});
	}

	private async requireService(caller: InferopsCaller): Promise<void> {
		if (!(await this.inferops.isServiceCaller(caller))) {
			throw new ForbiddenException(
				"Only the InferOps service account can write external links.",
			);
		}
	}

	private async recordExists(
		objectType: ExternalLinkObjectType,
		objectId: string,
	): Promise<boolean> {
		const where = { where: { id: objectId }, select: { id: true } };
		switch (objectType) {
			case "company":
				return (await this.db.company.findUnique(where)) !== null;
			case "deal":
				return (await this.db.deal.findUnique(where)) !== null;
			case "contact":
				return (await this.db.contact.findUnique(where)) !== null;
		}
	}

	private serialize(row: ExternalLinkRow): ExternalLink {
		return {
			id: row.id,
			objectType: row.objectType,
			objectId: row.objectId,
			system: row.system,
			referenceId: row.referenceId,
			subjectKind: row.subjectKind,
			subjectId: row.subjectId,
			address: row.address,
			createdAt: row.createdAt.toISOString(),
		};
	}
}
