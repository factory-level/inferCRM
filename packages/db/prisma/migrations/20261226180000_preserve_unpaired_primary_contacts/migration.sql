BEGIN;

CREATE FUNCTION "primary_sync_enabled"() RETURNS boolean AS $$
    SELECT EXISTS (
        SELECT 1 FROM "primaryWebhookBinding" WHERE "id" = 1 AND "enabled" FOR SHARE
    );
$$ LANGUAGE sql;

DROP TRIGGER "contact_clear_invalid_primary" ON "contact";
CREATE TRIGGER "contact_clear_invalid_primary"
AFTER UPDATE OF "companyId", "archivedAt" ON "contact"
FOR EACH ROW WHEN (
    (NEW."archivedAt" IS NOT NULL OR NEW."companyId" IS DISTINCT FROM OLD."companyId")
    AND "primary_sync_enabled"()
)
EXECUTE FUNCTION "contact_clear_invalid_primary"();

DROP TRIGGER "companyContact_clear_invalid_primary" ON "companyContact";
CREATE TRIGGER "companyContact_clear_invalid_primary"
AFTER DELETE ON "companyContact"
FOR EACH ROW WHEN (OLD."isPrimary" AND "primary_sync_enabled"())
EXECUTE FUNCTION "companyContact_clear_invalid_primary"();

DROP TRIGGER "company_retire_primary" ON "company";
CREATE TRIGGER "company_retire_primary"
AFTER UPDATE OF "archivedAt" ON "company"
FOR EACH ROW WHEN (
    NEW."archivedAt" IS NOT NULL AND NEW."primaryContactId" IS NOT NULL
    AND "primary_sync_enabled"()
)
EXECUTE FUNCTION "company_retire_primary"();

COMMIT;
