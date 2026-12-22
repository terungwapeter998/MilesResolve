-- migration: 003_registry_history_integrity
-- domain: tenancy (BC-01)
-- purpose: lifecycle history is written only by the registry; history tables cannot be truncated; memberships cannot be deleted; no role creates temporary objects
-- compatibility: contract
-- recovery: reversible: drop the triggers added here and GRANT TEMPORARY ON DATABASE to PUBLIC; no data is changed
-- tenant-impact: high
-- security-review: Phase 7 doc 01 findings D-F02, D-F03, D-F04; independent review pending
-- dynamic-sql-reviewed: Phase 7; the only dynamic statement quotes current_database() with format %I and takes no input
-- Applied after tenant-context 002 and identity 003, as a superuser. Runs in one transaction: it applies completely or not at all.
-- The database-level REVOKE is not carried by a plain pg_dump of one database: re-apply it after a restore (Phase 7 runbooks).

BEGIN;

-- pg_trigger_depth() is used as proof of "called by the schema's own trigger". A role that can create temporary tables can create
-- its own trigger and satisfy that proof, so temporary objects are withdrawn from everyone who is not a superuser or the database owner.
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

SET ROLE mr_owner;

CREATE FUNCTION platform.tenant_event_origin() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN -- 1 is this trigger alone: a direct INSERT
    RAISE EXCEPTION 'tenant event: written only by the registry' USING ERRCODE = '42501';
  END IF;
  NEW.at := now();
  NEW.actor := session_user;
  RETURN NEW;
END
$$;
CREATE TRIGGER tenant_event_origin BEFORE INSERT ON platform.tenant_lifecycle_event
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_event_origin();

CREATE FUNCTION platform.no_truncate() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION '%.%: history is never truncated', TG_TABLE_SCHEMA, TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER tenant_no_truncate BEFORE TRUNCATE ON platform.tenant
  FOR EACH STATEMENT EXECUTE FUNCTION platform.no_truncate();
CREATE TRIGGER tenant_event_no_truncate BEFORE TRUNCATE ON platform.tenant_lifecycle_event
  FOR EACH STATEMENT EXECUTE FUNCTION platform.no_truncate();
CREATE TRIGGER membership_no_truncate BEFORE TRUNCATE ON app.membership
  FOR EACH STATEMENT EXECUTE FUNCTION platform.no_truncate();

CREATE FUNCTION app.membership_no_delete() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'membership: rows are never deleted' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER membership_no_delete BEFORE DELETE ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_no_delete();

RESET ROLE;

COMMIT;
