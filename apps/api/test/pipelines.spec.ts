import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { DEFAULT_PIPELINE_ID, DEFAULT_STAGE_IDS } from "@crm/db/pipeline";
import type { AgentTriggerService } from "../src/agent/agent-trigger.service";
import { ActivityStampService } from "../src/crm/activity-stamp.service";
import { ConversionService } from "../src/currency/conversion.service";
import { DealsService } from "../src/deals/deals.service";
import { FieldsService } from "../src/fields/fields.service";
import { PipelinesService } from "../src/pipelines/pipelines.service";
import { withDiscardedCrmEvents } from "./agent-trigger.stub";

const suffix = crypto.randomUUID();
const ownerId = `pipeline-owner-${suffix}`;
const agent = {
	withCrmEvents: withDiscardedCrmEvents,
} as unknown as AgentTriggerService;
const pipelines = new PipelinesService(db);
const deals = new DealsService(
	db,
	agent,
	new ActivityStampService(db),
	new ConversionService(db),
	new FieldsService(db, agent),
);
const pipelineIds: string[] = [];
let companyId = "";

async function errorOf(work: () => Promise<unknown>): Promise<Error | null> {
	try {
		await work();
		return null;
	} catch (cause) {
		return cause as Error;
	}
}

async function newPipeline(name: string) {
	const created = await pipelines.createPipeline({ name: `${name} ${suffix}` });
	pipelineIds.push(created.id);
	return created;
}

beforeAll(async () => {
	await db.user.create({
		data: {
			id: ownerId,
			name: "Pipeline Owner",
			email: `${ownerId}@example.test`,
		},
	});
	const company = await db.company.create({
		data: { name: `Pipeline company ${suffix}` },
		select: { id: true },
	});
	companyId = company.id;
});

afterAll(async () => {
	const owned = await db.deal.findMany({
		where: { ownerId },
		select: { id: true },
	});
	const ids = owned.map((deal) => deal.id);
	await db.activity.deleteMany({ where: { dealId: { in: ids } } });
	await db.deal.deleteMany({ where: { id: { in: ids } } });
	await db.pipelineStage.deleteMany({
		where: { pipelineId: { in: pipelineIds } },
	});
	await db.pipeline.deleteMany({ where: { id: { in: pipelineIds } } });
	await db.company.deleteMany({ where: { id: companyId } });
	await db.user.deleteMany({ where: { id: ownerId } });
});

describe("pipelines", () => {
	it("lists the migrated default pipeline with its fixed stage ids", async () => {
		const listed = await pipelines.list(false);
		const sales = listed.find(
			(pipeline) => pipeline.id === DEFAULT_PIPELINE_ID,
		);
		expect(sales?.stages.map((stage) => [stage.id, stage.outcome])).toEqual([
			[DEFAULT_STAGE_IDS.demoBooked, "OPEN"],
			[DEFAULT_STAGE_IDS.qualifiedToBuy, "OPEN"],
			[DEFAULT_STAGE_IDS.decisionMakerBoughtIn, "OPEN"],
			[DEFAULT_STAGE_IDS.contractSent, "OPEN"],
			[DEFAULT_STAGE_IDS.closedWon, "WON"],
			[DEFAULT_STAGE_IDS.closedLost, "LOST"],
			[DEFAULT_STAGE_IDS.unqualified, "LOST"],
		]);
	});

	it("creates more than one pipeline, each with an open, a won and a lost stage", async () => {
		const first = await newPipeline("Renewals");
		const second = await newPipeline("Partners");

		expect(second.position).toBeGreaterThan(first.position);
		expect(first.stages.map((stage) => [stage.name, stage.outcome])).toEqual([
			["New", "OPEN"],
			["Won", "WON"],
			["Lost", "LOST"],
		]);
		const listed = (await pipelines.list(false)).map((pipeline) => pipeline.id);
		expect(listed).toContain(first.id);
		expect(listed).toContain(second.id);
	});

	it("creates, renames and reorders stages", async () => {
		const pipeline = await newPipeline("Ordering");
		const quoted = await pipelines.createStage({
			pipelineId: pipeline.id,
			name: "Quoted",
			outcome: "OPEN",
		});
		expect(quoted.position).toBe(3);

		const renamed = await pipelines.renameStage({
			id: quoted.id,
			name: "Quote sent",
		});
		expect(renamed.name).toBe("Quote sent");

		const [open, won, lost] = pipeline.stages;
		const order = [open?.id, quoted.id, won?.id, lost?.id].map(String);
		const reordered = await pipelines.reorderStages({
			pipelineId: pipeline.id,
			stageIds: order,
		});
		expect(reordered.map((stage) => stage.id)).toEqual(order);
		expect(reordered.map((stage) => stage.position)).toEqual([0, 1, 2, 3]);
	});

	it("refuses a reorder that leaves out or repeats a stage", async () => {
		const pipeline = await newPipeline("Bad order");
		const [open, won] = pipeline.stages;

		expect(
			(
				await errorOf(() =>
					pipelines.reorderStages({
						pipelineId: pipeline.id,
						stageIds: [String(open?.id), String(won?.id)],
					}),
				)
			)?.message,
		).toMatch(/exactly once/);
		expect(
			(
				await errorOf(() =>
					pipelines.reorderStages({
						pipelineId: pipeline.id,
						stageIds: [String(open?.id), String(open?.id), String(won?.id)],
					}),
				)
			)?.message,
		).toMatch(/exactly once/);
	});

	it("archives a stage but never the last open one", async () => {
		const pipeline = await newPipeline("Archive");
		const [open, won] = pipeline.stages;

		expect(
			(await errorOf(() => pipelines.archiveStage(String(open?.id))))?.message,
		).toMatch(/at least one open stage/);

		await pipelines.archiveStage(String(won?.id));
		const archived = await db.pipelineStage.findUniqueOrThrow({
			where: { id: String(won?.id) },
			select: { archivedAt: true },
		});
		expect(archived.archivedAt).not.toBeNull();
		const listed = await pipelines.list(false);
		expect(
			listed
				.find((candidate) => candidate.id === pipeline.id)
				?.stages.map((stage) => stage.id),
		).not.toContain(won?.id);
	});

	it("refuses a stage on a pipeline that does not exist", async () => {
		expect(
			(
				await errorOf(() =>
					pipelines.createStage({
						pipelineId: `missing-${suffix}`,
						name: "Nowhere",
						outcome: "OPEN",
					}),
				)
			)?.message,
		).toMatch(/No pipeline/);
	});
});

describe("deal stages", () => {
	it("starts a new deal in the first open stage of the default pipeline", async () => {
		const deal = await deals.create({
			name: `Default stage ${suffix}`,
			companyId,
			ownerId,
		});
		expect(
			await db.deal.findUniqueOrThrow({
				where: { id: deal.id },
				select: { stageId: true },
			}),
		).toEqual({ stageId: DEFAULT_STAGE_IDS.demoBooked });
	});

	it("moves a deal to a stage of another pipeline", async () => {
		const pipeline = await newPipeline("Moves");
		const deal = await deals.create({
			name: `Mover ${suffix}`,
			companyId,
			ownerId,
		});
		const target = String(pipeline.stages[0]?.id);

		const moved = await deals.setStage(
			{ id: deal.id, stageId: target },
			ownerId,
		);
		expect(moved.changed).toBe(true);
		expect(moved.stage).toMatchObject({ id: target, pipelineId: pipeline.id });
	});

	it("will not close a deal into a lost stage without a reason", async () => {
		const pipeline = await newPipeline("Lost reason");
		const lost = pipeline.stages.find((stage) => stage.outcome === "LOST");
		const deal = await deals.create({
			name: `Lost ${suffix}`,
			companyId,
			ownerId,
			stageId: String(pipeline.stages[0]?.id),
		});

		expect(
			await errorOf(() =>
				deals.setStage({ id: deal.id, stageId: String(lost?.id) }, ownerId),
			),
		).not.toBeNull();

		const closed = await deals.setStage(
			{ id: deal.id, stageId: String(lost?.id), closedReason: "No budget" },
			ownerId,
		);
		expect(closed.stage.outcome).toBe("LOST");
		const row = await db.deal.findUniqueOrThrow({
			where: { id: deal.id },
			select: { closedReason: true, closedAt: true },
		});
		expect(row.closedReason).toBe("No budget");
		expect(row.closedAt).not.toBeNull();
	});

	it("will not move a deal into an archived stage", async () => {
		const pipeline = await newPipeline("Archived target");
		const won = pipeline.stages.find((stage) => stage.outcome === "WON");
		await pipelines.archiveStage(String(won?.id));
		const deal = await deals.create({
			name: `Archived target ${suffix}`,
			companyId,
			ownerId,
		});

		expect(
			await errorOf(() =>
				deals.setStage({ id: deal.id, stageId: String(won?.id) }, ownerId),
			),
		).not.toBeNull();
		expect(
			await errorOf(() =>
				deals.create({
					name: `Archived start ${suffix}`,
					companyId,
					ownerId,
					stageId: String(won?.id),
				}),
			),
		).not.toBeNull();
	});
});
