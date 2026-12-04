import {
	type Db,
	type ExternalLinkModel as ExternalLinkRow,
	Prisma as PrismaNamespace,
} from "@crm/db";
import {
	ForbiddenException,
	Injectable,
	Logger,
	NotFoundException,
	ServiceUnavailableException,
} from "@nestjs/common";
import { InjectDatabase } from "../database/database.constants";
import {
	EXTERNAL_LINK_SYSTEM,
	type ExternalLink,
	type ExternalLinkCreateInput,
	type ExternalLinkListInput,
	type ExternalLinkObjectType,
	inferopsRemoveAnswer,
	inferopsResolveAnswer,
} from "./external-links.contracts";
import {
	type InferopsCaller,
	type InferopsClient,
	InjectInferopsClient,
} from "./inferops-client";

const REFUSED_BY_INFEROPS = new Set([403, 404]);

@Injectable()
export class ExternalLinksService {
	private readonly logger = new Logger(ExternalLinksService.name);

	constructor(
		@InjectDatabase() private readonly db: Db,
		@InjectInferopsClient() private readonly inferops: InferopsClient,
	) {}

	async create(
		caller: InferopsCaller,
		input: ExternalLinkCreateInput,
	): Promise<{ externalLink: ExternalLink; created: boolean }> {
		await this.requireService(caller);

		const existing = await this.db.externalLink.findUnique({
			where: { referenceId: input.referenceId },
		});
		if (existing) {
			return { externalLink: this.serialize(existing), created: false };
		}

		if (!(await this.recordExists(input.objectType, input.objectId))) {
			throw new NotFoundException(
				`No ${input.objectType} with id ${input.objectId}.`,
			);
		}

		try {
			const row = await this.db.externalLink.create({
				data: {
					objectType: input.objectType,
					objectId: input.objectId,
					system: EXTERNAL_LINK_SYSTEM,
					referenceId: input.referenceId,
					subjectKind: input.subjectKind,
					subjectId: input.subjectId,
					address: input.address,
					label: input.label ?? null,
				},
			});
			this.logger.log({
				message: "External link created",
				referenceId: row.referenceId,
				objectType: row.objectType,
				objectId: row.objectId,
				subjectKind: row.subjectKind,
				userId: caller.userId,
			});
			return { externalLink: this.serialize(row), created: true };
		} catch (error) {
			if (
				error instanceof PrismaNamespace.PrismaClientKnownRequestError &&
				error.code === "P2002"
			) {
				const row = await this.db.externalLink.findUniqueOrThrow({
					where: { referenceId: input.referenceId },
				});
				return { externalLink: this.serialize(row), created: false };
			}
			throw error;
		}
	}

	async removeReference(
		caller: InferopsCaller,
		referenceId: string,
	): Promise<{ removed: boolean }> {
		await this.requireService(caller);
		const removed = await this.deleteLocal(referenceId, caller.userId, "none");
		return { removed };
	}

	async list(input: ExternalLinkListInput): Promise<ExternalLink[]> {
		const rows = await this.db.externalLink.findMany({
			where: { objectType: input.objectType, objectId: input.objectId },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		});
		return rows.map((row) => this.serialize(row));
	}

	async resolve(
		person: InferopsCaller,
		referenceId: string,
	): Promise<{ href: string }> {
		const link = await this.db.externalLink.findUnique({
			where: { referenceId },
			select: { address: true },
		});
		if (!link) {
			throw new NotFoundException("This link is no longer in the CRM.");
		}

		const query = new URLSearchParams({
			address: link.address,
			destination: "page",
		});
		const response = await this.callInferops(
			person,
			`/resources/resolve?${query.toString()}`,
			{ method: "GET" },
			"InferOps can't open this link right now.",
		);

		if (REFUSED_BY_INFEROPS.has(response.status)) {
			throw new NotFoundException("This is not available to you.");
		}
		if (!response.ok) {
			throw new ServiceUnavailableException(
				`InferOps could not open this link (${response.status}).`,
			);
		}

		const answer = inferopsResolveAnswer.safeParse(
			await response.json().catch(() => null),
		);
		if (!answer.success) {
			throw new ServiceUnavailableException(
				"InferOps answered with a link the CRM can't open.",
			);
		}
		return { href: answer.data.href };
	}

	async remove(
		person: InferopsCaller,
		referenceId: string,
	): Promise<{ removed: boolean }> {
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

		const removedHere = await this.deleteLocal(
			referenceId,
			person.userId,
			answer.data.backLink,
		);
		return { removed: answer.data.removed || removedHere };
	}

	private async callInferops(
		person: InferopsCaller,
		path: string,
		init: RequestInit,
		unreachable: string,
	): Promise<Response> {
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
		if (!response) {
			throw new ServiceUnavailableException(
				"InferOps is not connected to this CRM. Nothing was changed.",
			);
		}
		return response;
	}

	private async deleteLocal(
		referenceId: string,
		userId: string,
		backLink: string,
	): Promise<boolean> {
		try {
			const row = await this.db.externalLink.delete({
				where: { referenceId },
			});
			this.logger.log({
				message: "External link removed",
				referenceId,
				objectType: row.objectType,
				objectId: row.objectId,
				backLink,
				userId,
			});
			return true;
		} catch (error) {
			if (
				error instanceof PrismaNamespace.PrismaClientKnownRequestError &&
				error.code === "P2025"
			) {
				return false;
			}
			throw error;
		}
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
			label: row.label,
			createdAt: row.createdAt.toISOString(),
		};
	}
}
