-- migration: 002_backfill
-- domain: platform kernel
-- purpose: an operator gives a consumer the earlier events it subscribes to and never received
-- compatibility: expand
-- recovery: reversible: drop the trigger, functions, table and new grants; deliveries already made stay
-- tenant-impact: high
-- security-review: not yet reviewed; mr_platform reads event keys (not data) of every tenant
-- Requires events 001. Applied as a superuser. A delivery that exists, processed or not, is never repeated.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE app.event_backfill (
  tenant_id uuid        NOT NULL REFERENCES platform.tenant (id),
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  consumer  text        NOT NULL,
  since     timestamptz NOT NULL,
  operator  uuid        NOT NULL,
  db_user   text        NOT NULL,
  reason    text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
ALTER TABLE app.event_backfill ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.event_backfill FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.event_backfill TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY operator_log ON app.event_backfill TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY operator_backfill_keys ON app.event FOR SELECT TO mr_platform USING (true);

CREATE FUNCTION events.apply_backfill() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.event_delivery (tenant_id, consumer, event_id, seq, ordering_key)
  SELECT e.tenant_id, s.consumer, e.id, e.seq, CASE WHEN s.ordered THEN e.aggregate_type || ':' || e.aggregate_id::text END
  FROM app.event e JOIN events.subscription s ON s.type = e.type AND s.consumer = NEW.consumer
  WHERE e.tenant_id = NEW.tenant_id AND e.recorded_at >= NEW.since
  ON CONFLICT (tenant_id, consumer, event_id) DO NOTHING;
  RETURN NULL;
END
$$;
CREATE TRIGGER operator_record BEFORE INSERT ON app.event_backfill FOR EACH ROW EXECUTE FUNCTION events.operator_record();
CREATE TRIGGER apply_backfill AFTER INSERT ON app.event_backfill FOR EACH ROW EXECUTE FUNCTION events.apply_backfill();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.event_backfill FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.event_backfill FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

RESET ROLE;

REVOKE ALL ON app.event_backfill FROM PUBLIC;
GRANT SELECT ON app.event_backfill TO mr_app;
GRANT SELECT, INSERT (tenant_id, consumer, since, operator, db_user, reason) ON app.event_backfill TO mr_platform;
GRANT SELECT (tenant_id, id, seq, type, aggregate_type, aggregate_id, recorded_at) ON app.event TO mr_platform;
GRANT INSERT (tenant_id, consumer, event_id, seq, ordering_key) ON app.event_delivery TO mr_platform; -- the guard allows only the trigger

COMMIT;
