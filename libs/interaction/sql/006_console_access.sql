-- migration: 006_console_access
-- domain: BC-03 interaction
-- purpose: people manage their tenant's inbound connections, and every reading of a message by a person is recorded
-- compatibility: expand
-- recovery: reversible: drop the trigger, function and table, revoke the new grants
-- tenant-impact: high
-- security-review: not yet reviewed
-- index-lock-ack: none; no index is added to an existing table
-- Requires interaction 001 and customer 001 (permissions). The application role still cannot read message content or secret_ref.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE app.content_access (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  receipt_id   uuid        NOT NULL,
  principal_id uuid        NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id)
);
ALTER TABLE app.content_access ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.content_access FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.content_access TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

CREATE FUNCTION app.content_access_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM app.require('customer.read');
  NEW.principal_id := app.current_principal(); -- whoever the token says
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER content_access_guard BEFORE INSERT ON app.content_access
  FOR EACH ROW EXECUTE FUNCTION app.content_access_guard();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.content_access FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.content_access FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

-- What the application role may do to a connection. A tenant's own secret references only, so that no tenant can name another's.
CREATE FUNCTION app.connection_admin_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    PERFORM app.require('customer.administer');
    IF TG_OP = 'INSERT' THEN
      IF NEW.secret_ref !~ ('^' || app.current_tenant()::text || '/[A-Za-z0-9_-]{1,64}$') THEN
        RAISE EXCEPTION 'connection: the secret reference must be the tenant''s own' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.retention_days < OLD.retention_days THEN
      PERFORM app.require('customer.erase'); -- shortening destroys content early
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER connection_admin_guard BEFORE INSERT OR UPDATE ON app.inbound_connection
  FOR EACH ROW EXECUTE FUNCTION app.connection_admin_guard();

RESET ROLE;

REVOKE ALL ON app.content_access FROM PUBLIC;
GRANT SELECT, INSERT (tenant_id, receipt_id) ON app.content_access TO mr_app;
GRANT INSERT (tenant_id, channel, label, secret_ref, max_per_minute, retention_days),
  UPDATE (label, max_per_minute, retention_days, state) ON app.inbound_connection TO mr_app;
GRANT SELECT (has_body) ON app.inbound_receipt TO mr_app;

COMMIT;
