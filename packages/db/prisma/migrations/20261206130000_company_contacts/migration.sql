-- CreateTable
CREATE TABLE "contactGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contactGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companyContact" (
    "companyId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "groupId" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companyContact_pkey" PRIMARY KEY ("companyId","contactId")
);

-- CreateIndex
CREATE UNIQUE INDEX "contactGroup_name_key" ON "contactGroup"("name");

-- CreateIndex
CREATE INDEX "contactGroup_position_idx" ON "contactGroup"("position");

-- CreateIndex
CREATE INDEX "companyContact_contactId_idx" ON "companyContact"("contactId");

-- CreateIndex
CREATE INDEX "companyContact_groupId_idx" ON "companyContact"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "companyContact_one_primary_key" ON "companyContact"("companyId") WHERE ("isPrimary" = true);

-- AddForeignKey
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "contactGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill
INSERT INTO "companyContact" ("companyId", "contactId")
SELECT "companyId", "id" FROM "contact" WHERE "companyId" IS NOT NULL;

INSERT INTO "companyContact" ("companyId", "contactId", "isPrimary")
SELECT "id", "primaryContactId", true FROM "company" WHERE "primaryContactId" IS NOT NULL
ON CONFLICT ("companyId", "contactId") DO UPDATE SET "isPrimary" = true;

-- CreateFunction
CREATE FUNCTION "companyContact_follow_employer"() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD."companyId" IS NOT NULL AND NEW."companyId" IS DISTINCT FROM OLD."companyId" THEN
        DELETE FROM "companyContact"
        WHERE "companyId" = OLD."companyId" AND "contactId" = OLD."id"
          AND "groupId" IS NULL AND "isPrimary" = false;
    END IF;
    IF NEW."companyId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."companyId" IS DISTINCT FROM OLD."companyId") THEN
        INSERT INTO "companyContact" ("companyId", "contactId")
        VALUES (NEW."companyId", NEW."id")
        ON CONFLICT ("companyId", "contactId") DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- CreateTrigger
CREATE TRIGGER "contact_follow_employer"
AFTER INSERT OR UPDATE OF "companyId" ON "contact"
FOR EACH ROW EXECUTE FUNCTION "companyContact_follow_employer"();

-- CreateFunction
CREATE FUNCTION "companyContact_follow_primary"() RETURNS trigger AS $$
BEGIN
    UPDATE "companyContact" SET "isPrimary" = false
    WHERE "companyId" = NEW."id" AND "isPrimary" = true
      AND "contactId" IS DISTINCT FROM NEW."primaryContactId";
    IF NEW."primaryContactId" IS NOT NULL THEN
        INSERT INTO "companyContact" ("companyId", "contactId", "isPrimary")
        VALUES (NEW."id", NEW."primaryContactId", true)
        ON CONFLICT ("companyId", "contactId") DO UPDATE SET "isPrimary" = true;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- CreateTrigger
CREATE TRIGGER "company_follow_primary"
AFTER INSERT OR UPDATE OF "primaryContactId" ON "company"
FOR EACH ROW EXECUTE FUNCTION "companyContact_follow_primary"();
