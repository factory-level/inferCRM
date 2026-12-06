-- CreateEnum
CREATE TYPE "StageOutcome" AS ENUM ('OPEN', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'DELIVERED', 'FAILED');

-- CreateTable
CREATE TABLE "pipeline" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipelineStage" (
    "id" TEXT NOT NULL,
    "pipelineId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "outcome" "StageOutcome" NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipelineStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhookDelivery" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimToken" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "lastStatusCode" INTEGER,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pipeline_position_idx" ON "pipeline"("position");

-- CreateIndex
CREATE INDEX "pipelineStage_pipelineId_position_idx" ON "pipelineStage"("pipelineId", "position");

-- CreateIndex
CREATE INDEX "pipelineStage_outcome_idx" ON "pipelineStage"("outcome");

-- CreateIndex
CREATE INDEX "webhookDelivery_status_nextAttemptAt_idx" ON "webhookDelivery"("status", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "pipelineStage" ADD CONSTRAINT "pipelineStage_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "pipeline"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "pipeline" ("id", "name", "position", "updatedAt")
VALUES ('pipeline_default', 'Sales', 0, CURRENT_TIMESTAMP);

CREATE TEMPORARY TABLE "_stageMap" ("key" TEXT PRIMARY KEY, "id" TEXT NOT NULL, "name" TEXT NOT NULL, "position" INTEGER NOT NULL, "outcome" "StageOutcome" NOT NULL);
INSERT INTO "_stageMap" VALUES
    ('DEMO_BOOKED', 'stage_demo_booked', 'Demo booked', 0, 'OPEN'),
    ('QUALIFIED_TO_BUY', 'stage_qualified_to_buy', 'Qualified to buy', 1, 'OPEN'),
    ('DECISION_MAKER_BOUGHT_IN', 'stage_decision_maker_bought_in', 'Decision maker in', 2, 'OPEN'),
    ('CONTRACT_SENT', 'stage_contract_sent', 'Contract sent', 3, 'OPEN'),
    ('CLOSED_WON', 'stage_closed_won', 'Closed won', 4, 'WON'),
    ('CLOSED_LOST', 'stage_closed_lost', 'Closed lost', 5, 'LOST'),
    ('UNQUALIFIED_TO_BUY', 'stage_unqualified', 'Unqualified', 6, 'LOST');

INSERT INTO "pipelineStage" ("id", "pipelineId", "name", "position", "outcome", "updatedAt")
SELECT "id", 'pipeline_default', "name", "position", "outcome", CURRENT_TIMESTAMP FROM "_stageMap";

ALTER TABLE "deal" ADD COLUMN "stageId" TEXT,
ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
UPDATE "deal" d SET "stageId" = m."id" FROM "_stageMap" m WHERE m."key" = d."stage"::TEXT;
ALTER TABLE "deal" ALTER COLUMN "stageId" SET NOT NULL;
DROP INDEX "deal_stage_idx";
ALTER TABLE "deal" DROP COLUMN "stage";
DROP TYPE "DealStage";
CREATE INDEX "deal_stageId_idx" ON "deal"("stageId");
ALTER TABLE "deal" ADD CONSTRAINT "deal_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "pipelineStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "activity" a SET "meta" = a."meta"
    || jsonb_build_object('from', coalesce((SELECT m."id" FROM "_stageMap" m WHERE m."key" = a."meta"->>'from'), a."meta"->>'from'))
    || jsonb_build_object('to', coalesce((SELECT m."id" FROM "_stageMap" m WHERE m."key" = a."meta"->>'to'), a."meta"->>'to'))
WHERE a."type" = 'STAGE_CHANGE' AND jsonb_typeof(a."meta") = 'object'
    AND ((a."meta"->>'from') IN (SELECT "key" FROM "_stageMap") OR (a."meta"->>'to') IN (SELECT "key" FROM "_stageMap"));

UPDATE "savedView" v SET "filters" = jsonb_set(v."filters", '{stage}', (
    SELECT coalesce(jsonb_agg(coalesce(m."id", s.value)), '[]'::jsonb)
    FROM jsonb_array_elements_text(v."filters"->'stage') s
    LEFT JOIN "_stageMap" m ON m."key" = s.value))
WHERE v."entity" = 'DEAL' AND jsonb_typeof(v."filters"->'stage') = 'array';

DROP TABLE "_stageMap";
