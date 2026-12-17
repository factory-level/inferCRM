-- CreateEnum
CREATE TYPE "ExternalLinkObjectType" AS ENUM ('company', 'deal', 'contact');

-- CreateEnum
CREATE TYPE "ExternalLinkSubjectKind" AS ENUM ('project', 'work_item', 'location');

-- CreateTable
CREATE TABLE "externalLink" (
    "id" TEXT NOT NULL,
    "objectType" "ExternalLinkObjectType" NOT NULL,
    "objectId" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "subjectKind" "ExternalLinkSubjectKind" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "externalLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "externalLink_referenceId_key" ON "externalLink"("referenceId");

-- CreateIndex
CREATE INDEX "externalLink_objectType_objectId_idx" ON "externalLink"("objectType", "objectId");

-- CreateTable
CREATE TABLE "externalLinkRemoval" (
    "referenceId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "externalLinkRemoval_pkey" PRIMARY KEY ("referenceId")
);
