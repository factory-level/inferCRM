BEGIN;

ALTER TABLE "company" ADD COLUMN "primaryContactRevision" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "company_primaryContactRevision_check" CHECK ("primaryContactRevision" >= 0);

CREATE TABLE "primaryWebhookBinding" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "connectionId" UUID NOT NULL,
    "instanceId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "primaryWebhookBinding_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "primaryWebhookBinding_singleton" CHECK ("id" = 1),
    CONSTRAINT "primaryWebhookBinding_scope" CHECK (
        "generation" > 0 AND length("tenantId") > 0 AND length("spaceId") > 0
        AND length("environmentId") > 0 AND "instanceId" ~ '^[A-Za-z0-9_-]{1,128}$'
    )
);

CREATE FUNCTION "company_number_primary"() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW."primaryContactRevision" := CASE WHEN NEW."primaryContactId" IS NULL THEN 0 ELSE 1 END;
    ELSIF NEW."primaryContactId" IS DISTINCT FROM OLD."primaryContactId" THEN
        NEW."primaryContactRevision" := OLD."primaryContactRevision" + 1;
        IF NEW."updatedAt" IS NOT DISTINCT FROM OLD."updatedAt" THEN
            NEW."updatedAt" := clock_timestamp() AT TIME ZONE 'UTC';
        END IF;
    ELSE
        NEW."primaryContactRevision" := OLD."primaryContactRevision";
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "company_number_primary"
BEFORE INSERT OR UPDATE OF "primaryContactId", "primaryContactRevision" ON "company"
FOR EACH ROW EXECUTE FUNCTION "company_number_primary"();

CREATE FUNCTION "company_publish_primary"() RETURNS trigger AS $$
DECLARE
    binding "primaryWebhookBinding"%ROWTYPE;
    delivery TEXT;
    resource TEXT;
    sequence_id INTEGER;
    source_time TIMESTAMP(3);
    event_time TIMESTAMP(3);
BEGIN
    IF (TG_OP = 'UPDATE' AND OLD."primaryContactId" IS NOT DISTINCT FROM NEW."primaryContactId")
        OR (TG_OP = 'INSERT' AND NEW."primaryContactId" IS NULL)
        OR (TG_OP = 'DELETE' AND OLD."primaryContactId" IS NULL) THEN
        RETURN NULL;
    END IF;
    SELECT * INTO binding FROM "primaryWebhookBinding" WHERE "id" = 1 AND "enabled" FOR SHARE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    delivery := gen_random_uuid()::text;
    event_time := clock_timestamp() AT TIME ZONE 'UTC';
    IF TG_OP = 'DELETE' THEN
        resource := OLD."id";
        sequence_id := OLD."primaryContactRevision" + 1;
        source_time := event_time;
    ELSE
        resource := NEW."id";
        sequence_id := NEW."primaryContactRevision";
        source_time := NEW."updatedAt";
    END IF;
    INSERT INTO "webhookDelivery" ("id", "event", "payload")
    VALUES (delivery, 'company.primary_contact_changed', jsonb_build_object(
        'id', delivery,
        'type', 'company.primary_contact_changed',
        'occurredAt', to_char(event_time, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'data', jsonb_build_object(
            'version', 1,
            'companyId', resource,
            'relationshipRevision', sequence_id,
            'revision', to_char(source_time, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'connectionId', binding."connectionId",
            'generation', binding."generation",
            'instanceId', binding."instanceId"
        )
    ));
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "company_publish_primary"
AFTER INSERT OR UPDATE OF "primaryContactId" OR DELETE ON "company"
FOR EACH ROW EXECUTE FUNCTION "company_publish_primary"();

CREATE FUNCTION "contact_clear_invalid_primary"() RETURNS trigger AS $$
BEGIN
    IF NEW."archivedAt" IS NOT NULL THEN
        UPDATE "company" SET "primaryContactId" = NULL WHERE "primaryContactId" = NEW."id";
    ELSIF NEW."companyId" IS DISTINCT FROM OLD."companyId" THEN
        UPDATE "company" SET "primaryContactId" = NULL
            WHERE "id" = OLD."companyId" AND "primaryContactId" = NEW."id";
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "contact_clear_invalid_primary"
AFTER UPDATE OF "companyId", "archivedAt" ON "contact"
FOR EACH ROW EXECUTE FUNCTION "contact_clear_invalid_primary"();

CREATE FUNCTION "companyContact_clear_invalid_primary"() RETURNS trigger AS $$
BEGIN
    UPDATE "company" SET "primaryContactId" = NULL
        WHERE "id" = OLD."companyId" AND "primaryContactId" = OLD."contactId";
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "companyContact_clear_invalid_primary"
AFTER DELETE ON "companyContact"
FOR EACH ROW WHEN (OLD."isPrimary") EXECUTE FUNCTION "companyContact_clear_invalid_primary"();

CREATE FUNCTION "company_retire_primary"() RETURNS trigger AS $$
BEGIN
    UPDATE "company" SET "primaryContactId" = NULL WHERE "id" = NEW."id" AND "primaryContactId" IS NOT NULL;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "company_retire_primary"
AFTER UPDATE OF "archivedAt" ON "company"
FOR EACH ROW WHEN (NEW."archivedAt" IS NOT NULL AND NEW."primaryContactId" IS NOT NULL)
EXECUTE FUNCTION "company_retire_primary"();

COMMIT;
