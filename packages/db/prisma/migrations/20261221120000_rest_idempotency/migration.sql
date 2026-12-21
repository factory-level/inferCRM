-- CreateEnum
CREATE TYPE "RestIdempotencyState" AS ENUM ('PENDING', 'DONE');

-- CreateTable
CREATE TABLE "RestIdempotencyKey" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "state" "RestIdempotencyState" NOT NULL DEFAULT 'PENDING',
    "outcome" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RestIdempotencyKey_pkey" PRIMARY KEY ("userId","key")
);

-- CreateIndex
CREATE INDEX "RestIdempotencyKey_createdAt_idx" ON "RestIdempotencyKey"("createdAt");
