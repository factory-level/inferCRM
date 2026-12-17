import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { db } from "@crm/db";
import { DEFAULT_PIPELINE_ID, DEFAULT_STAGE_IDS } from "@crm/db/pipeline";
import { SQL } from "bun";
import { ConversionService } from "../src/currency/conversion.service";
import { DashboardService } from "../src/dashboard/dashboard.service";

const MIGRATION = new URL(
	"../../../packages/db/prisma/migrations/20261206150000_pipeline_stages/migration.sql",
	import.meta.url,
);

const OLD_STAGES = [
	"DEMO_BOOKED",
	"QUALIFIED_TO_BUY",
	"DECISION_MAKER_BOUGHT_IN",
	"CONTRACT_SENT",
	"CLOSED_WON",
	"CLOSED_LOST",
	"UNQUALIFIED_TO_BUY",
] as const;

const schema = `migration_${crypto.randomUUID().replaceAll("-", "")}`;
const suffix = crypto.randomUUID();
const analystId = `migration-analyst-${suffix}`;
let sql: SQL;
let companyId = "";

beforeAll(async () => {
	const raw = process.env.TEST_DATABASE_URL ?? "";
	const url = raw ? new URL(raw) : undefined;
	url?.searchParams.delete("schema");
	sql = new SQL(url?.toString() ?? raw);
	await sql.unsafe(`CREATE SCHEMA "${schema}"`);
	await sql.begin(async (tx) => {
		await tx.unsafe(`SET LOCAL search_path TO "${schema}"`);
		await tx.unsafe(`
			CREATE TYPE "DealStage" AS ENUM (${OLD_STAGES.map((stage) => `'${stage}'`).join(", ")});
			CREATE TABLE "deal" ("id" TEXT PRIMARY KEY, "stage" "DealStage" NOT NULL DEFAULT 'DEMO_BOOKED');
			CREATE INDEX "deal_stage_idx" ON "deal"("stage");
			CREATE TABLE "activity" ("id" TEXT PRIMARY KEY, "type" TEXT NOT NULL, "meta" JSONB);
			CREATE TABLE "savedView" ("id" TEXT PRIMARY KEY, "entity" TEXT NOT NULL, "filters" JSONB NOT NULL);
			INSERT INTO "deal" ("id", "stage") VALUES ${OLD_STAGES.map((stage) => `('deal-${stage}', '${stage}')`).join(", ")};
			INSERT INTO "activity" ("id", "type", "meta") VALUES
				('change', 'STAGE_CHANGE', '{"from": "DEMO_BOOKED", "to": "UNQUALIFIED_TO_BUY", "by": "agent"}'),
				('legacy', 'STAGE_CHANGE', '{"from": "NEGOTIATION", "to": "CLOSED_WON"}'),
				('note', 'NOTE', '{"from": "DEMO_BOOKED"}'),
				('empty', 'STAGE_CHANGE', NULL);
			INSERT INTO "savedView" ("id", "entity", "filters") VALUES
				('deals', 'DEAL', '{"stage": ["CONTRACT_SENT", "CLOSED_LOST", "SOMETHING_ELSE"], "owner": ["me"]}'),
				('people', 'CONTACT', '{"stage": ["CONTRACT_SENT"]}'),
				('plain', 'DEAL', '{"owner": ["me"]}');
		`);
		await tx.unsafe(await Bun.file(MIGRATION).text());
	});

	await db.user.create({
		data: {
			id: analystId,
			name: "Migration Analyst",
			email: `${analystId}@example.test`,
		},
	});
	const company = await db.company.create({
		data: { name: `Migration company ${suffix}` },
		select: { id: true },
	});
	companyId = company.id;
});

afterAll(async () => {
	await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
	await sql.close();
	await db.deal.deleteMany({ where: { ownerId: analystId } });
	await db.company.deleteMany({ where: { id: companyId } });
	await db.user.deleteMany({ where: { id: analystId } });
});

async function rows<T>(query: string): Promise<T[]> {
	return sql.begin(async (tx) => {
		await tx.unsafe(`SET LOCAL search_path TO "${schema}"`);
		return (await tx.unsafe(query)) as T[];
	});
}

describe("pipeline stages migration", () => {
	it("moves every old enum value to its fixed stage id and outcome", async () => {
		const deals = await rows<{ id: string; stageId: string; outcome: string }>(`
			SELECT d."id", d."stageId", s."outcome"::TEXT AS "outcome"
			FROM "deal" d JOIN "pipelineStage" s ON s."id" = d."stageId"
			WHERE s."pipelineId" = '${DEFAULT_PIPELINE_ID}'
			ORDER BY s."position"`);

		expect(deals).toEqual([
			{
				id: "deal-DEMO_BOOKED",
				stageId: DEFAULT_STAGE_IDS.demoBooked,
				outcome: "OPEN",
			},
			{
				id: "deal-QUALIFIED_TO_BUY",
				stageId: DEFAULT_STAGE_IDS.qualifiedToBuy,
				outcome: "OPEN",
			},
			{
				id: "deal-DECISION_MAKER_BOUGHT_IN",
				stageId: DEFAULT_STAGE_IDS.decisionMakerBoughtIn,
				outcome: "OPEN",
			},
			{
				id: "deal-CONTRACT_SENT",
				stageId: DEFAULT_STAGE_IDS.contractSent,
				outcome: "OPEN",
			},
			{
				id: "deal-CLOSED_WON",
				stageId: DEFAULT_STAGE_IDS.closedWon,
				outcome: "WON",
			},
			{
				id: "deal-CLOSED_LOST",
				stageId: DEFAULT_STAGE_IDS.closedLost,
				outcome: "LOST",
			},
			{
				id: "deal-UNQUALIFIED_TO_BUY",
				stageId: DEFAULT_STAGE_IDS.unqualified,
				outcome: "LOST",
			},
		]);
	});

	it("drops the old enum and column", async () => {
		expect(
			await rows<{ name: string }>(
				`SELECT typname AS name FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
				 WHERE n.nspname = '${schema}' AND typname = 'DealStage'`,
			),
		).toEqual([]);
		expect(
			await rows<{ name: string }>(
				`SELECT column_name AS name FROM information_schema.columns
				 WHERE table_schema = '${schema}' AND table_name = 'deal' AND column_name = 'stage'`,
			),
		).toEqual([]);
	});

	it("rewrites recorded stage changes and keeps values it does not know", async () => {
		const activities = await rows<{ id: string; meta: unknown }>(
			`SELECT "id", "meta" FROM "activity" ORDER BY "id"`,
		);
		expect(activities).toEqual([
			{
				id: "change",
				meta: {
					from: DEFAULT_STAGE_IDS.demoBooked,
					to: DEFAULT_STAGE_IDS.unqualified,
					by: "agent",
				},
			},
			{ id: "empty", meta: null },
			{
				id: "legacy",
				meta: { from: "NEGOTIATION", to: DEFAULT_STAGE_IDS.closedWon },
			},
			{ id: "note", meta: { from: "DEMO_BOOKED" } },
		]);
	});

	it("rewrites the stage filter of saved deal views only", async () => {
		const views = await rows<{ id: string; filters: unknown }>(
			`SELECT "id", "filters" FROM "savedView" ORDER BY "id"`,
		);
		expect(views).toEqual([
			{
				id: "deals",
				filters: {
					stage: [
						DEFAULT_STAGE_IDS.contractSent,
						DEFAULT_STAGE_IDS.closedLost,
						"SOMETHING_ELSE",
					],
					owner: ["me"],
				},
			},
			{ id: "people", filters: { stage: ["CONTRACT_SENT"] } },
			{ id: "plain", filters: { owner: ["me"] } },
		]);
	});
});

describe("won and lost on the migrated stages", () => {
	it("counts won and lost deals from the stage outcome", async () => {
		const closedAt = new Date();
		const deal = (stageId: string, closed: boolean, index: number) => ({
			name: `Migrated ${index} ${suffix}`,
			companyId,
			ownerId: analystId,
			stageId,
			closedAt: closed ? closedAt : null,
			closedReason:
				closed && stageId !== DEFAULT_STAGE_IDS.closedWon ? "Gone" : null,
		});
		await db.deal.createMany({
			data: [
				deal(DEFAULT_STAGE_IDS.closedWon, true, 1),
				deal(DEFAULT_STAGE_IDS.closedWon, true, 2),
				deal(DEFAULT_STAGE_IDS.closedLost, true, 3),
				deal(DEFAULT_STAGE_IDS.unqualified, true, 4),
				deal(DEFAULT_STAGE_IDS.contractSent, false, 5),
			],
		});

		const conversion = new ConversionService(db);
		const summary = await new DashboardService(db, conversion).summary(
			analystId,
			{ scope: "me" },
		);

		expect(summary.performance.wins).toBe(2);
		expect(summary.performance.losses).toBe(2);
		expect(summary.performance.winRate).toBe(0.5);
		expect(summary.wonThisMonth.count).toBe(2);
		expect(
			summary.pipeline.stages
				.filter((bucket) => bucket.count > 0)
				.map((bucket) => [bucket.stage.id, bucket.count]),
		).toEqual([[DEFAULT_STAGE_IDS.contractSent, 1]]);
	});
});
