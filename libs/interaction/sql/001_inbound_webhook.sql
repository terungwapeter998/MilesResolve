-- migration: 001_inbound_webhook
-- domain: interaction (BC-03)
-- purpose: inbound connections, durable receipts of signed webhooks and forwarded email, content retention and erasure, interaction.received
-- compatibility: expand
-- recovery: reversible: drop the two tables, the catalogue row and role mr_ingress; nothing older refers to them
-- tenant-impact: high
-- security-review: Phase 8 architecture design; mr_ingress reads connections of every tenant to route a request; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- index-lock-ack: every index is on a table created in this migration and still empty
-- Applied as a superuser after events 001. One transaction: all or nothing.

BEGIN;

CREATE ROLE mr_ingress LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
GRANT USAGE ON SCHEMA app, app_verify, events TO mr_ingress;
CREATE ROLE mr_maintenance LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
GRANT USAGE ON SCHEMA app TO mr_maintenance;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app_verify.verify_tenant(text), app_verify.verify_active_tenant(text) TO mr_ingress;

SET ROLE mr_owner;

-- The secret itself lives in a secret store; the row holds only its reference.
CREATE TABLE app.inbound_connection (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  channel        text        NOT NULL DEFAULT 'webhook' CHECK (channel IN ('webhook', 'email')),
  retention_days integer     NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 3650), -- content, not the record
  label          text        NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  secret_ref     text        NOT NULL CHECK (secret_ref ~ '^[A-Za-z0-9/_.-]{3,200}$'),
  max_per_minute integer     NOT NULL DEFAULT 600 CHECK (max_per_minute BETWEEN 1 AND 60000),
  state          text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'revoked')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.inbound_receipt (
  tenant_id             uuid        NOT NULL,
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  connection_id         uuid        NOT NULL,
  provider_message_id   text        NOT NULL CHECK (provider_message_id ~ '^[A-Za-z0-9._:-]{8,128}$'),
  body_sha256           text        NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  content_type          text        NOT NULL CHECK (content_type IN ('application/json', 'message/rfc822')),
  body                  bytea       CHECK (octet_length(body) <= 262144), -- the original bytes; NULL only after erasure
  has_body              boolean     GENERATED ALWAYS AS (body IS NOT NULL) STORED, -- lets erasure run without reading content
  signed_at             timestamptz NOT NULL,
  secret_slot           smallint    NOT NULL CHECK (secret_slot BETWEEN 0 AND 1),
  normalization_version integer     NOT NULL CHECK (normalization_version >= 1),
  status                text        NOT NULL CHECK (status IN ('accepted', 'quarantined')),
  reason                text        CHECK (reason ~ '^[a-z_]{1,40}$'),
  correlation_id        uuid        NOT NULL,
  received_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, connection_id, provider_message_id),
  FOREIGN KEY (tenant_id, connection_id) REFERENCES app.inbound_connection (tenant_id, id),
  CHECK ((status = 'quarantined') = (reason IS NOT NULL))
);
CREATE INDEX inbound_receipt_recent ON app.inbound_receipt (tenant_id, connection_id, received_at);

ALTER TABLE app.inbound_connection ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.inbound_connection FORCE ROW LEVEL SECURITY;
ALTER TABLE app.inbound_receipt ENABLE ROW LEVEL SECURITY;     ALTER TABLE app.inbound_receipt FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.inbound_connection TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress_route ON app.inbound_connection FOR SELECT TO mr_ingress USING (true);
CREATE POLICY operator_manage ON app.inbound_connection TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY tenant_isolation ON app.inbound_receipt TO mr_app, mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress_isolation ON app.event TO mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress_isolation ON app.event_delivery TO mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

CREATE FUNCTION app.inbound_connection_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'connection: rows are never removed' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id OR NEW.channel IS DISTINCT FROM OLD.channel
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'connection: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'revoked' THEN
    RAISE EXCEPTION 'connection: revoked is final' USING ERRCODE = '55000';
  END IF;
  NEW.revoked_at := CASE WHEN NEW.state = 'revoked' THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER connection_guard BEFORE UPDATE OR DELETE ON app.inbound_connection
  FOR EACH ROW EXECUTE FUNCTION app.inbound_connection_guard();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.inbound_connection
  FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

-- A receipt is evidence of what arrived. The only change allowed is erasing the content.
CREATE FUNCTION app.inbound_receipt_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM app.inbound_connection c
                   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.connection_id AND c.state = 'active') THEN
      RAISE EXCEPTION 'receipt: connection is not active' USING ERRCODE = '42501';
    END IF;
    NEW.received_at := now();
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.body IS NULL AND (to_jsonb(NEW) - 'body' - 'has_body') = (to_jsonb(OLD) - 'body' - 'has_body') THEN
    IF EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = OLD.tenant_id AND h.receipt_id = OLD.id AND h.released_at IS NULL) THEN
      RAISE EXCEPTION 'receipt: content is on hold' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'receipt: only the content can be erased' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER receipt_guard BEFORE INSERT OR UPDATE OR DELETE ON app.inbound_receipt
  FOR EACH ROW EXECUTE FUNCTION app.inbound_receipt_guard();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.inbound_receipt
  FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

-- A hold stops erasure, whether expired or requested, until it is released.
CREATE TABLE app.content_hold (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  receipt_id  uuid        NOT NULL,
  operator    uuid        NOT NULL,
  db_user     text        NOT NULL,
  reason      text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  at          timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  released_by uuid,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id)
);
CREATE TABLE app.content_erasure (
  tenant_id  uuid        NOT NULL,
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  receipt_id uuid        NOT NULL,
  cause      text        NOT NULL CHECK (cause IN ('expired', 'request')),
  operator   uuid,
  db_user    text        NOT NULL,
  reason     text,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id),
  CHECK ((cause = 'request') = (operator IS NOT NULL AND length(btrim(coalesce(reason, ''))) >= 20))
);
ALTER TABLE app.content_hold ENABLE ROW LEVEL SECURITY;     ALTER TABLE app.content_hold FORCE ROW LEVEL SECURITY;
ALTER TABLE app.content_erasure ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.content_erasure FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.content_hold TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.content_erasure TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY operator_hold ON app.content_hold TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY operator_erasure ON app.content_erasure TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY operator_content ON app.inbound_receipt TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_receipts ON app.inbound_receipt TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY retention_connections ON app.inbound_connection FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_holds ON app.content_hold FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY retention_log ON app.content_erasure TO mr_maintenance USING (true) WITH CHECK (true);

CREATE FUNCTION app.content_hold_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hold: rows are never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.operator);
    NEW.db_user := session_user;
    NEW.at := now();
    NEW.released_at := NULL;
    NEW.released_by := NULL;
    RETURN NEW;
  END IF;
  PERFORM events.authenticate_operator(NEW.released_by);
  IF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
     OR (to_jsonb(NEW) - 'released_at' - 'released_by') <> (to_jsonb(OLD) - 'released_at' - 'released_by') THEN
    RAISE EXCEPTION 'hold: only releasing is allowed, once' USING ERRCODE = '55000';
  END IF;
  NEW.released_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER content_hold_guard BEFORE INSERT OR UPDATE OR DELETE ON app.content_hold
  FOR EACH ROW EXECUTE FUNCTION app.content_hold_guard();

CREATE FUNCTION app.content_erasure_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.cause = 'request' THEN
    PERFORM events.authenticate_operator(NEW.operator);
  ELSIF current_user <> 'mr_maintenance' THEN
    RAISE EXCEPTION 'erasure: only retention records expiry' USING ERRCODE = '42501';
  ELSIF NOT EXISTS (SELECT 1 FROM app.inbound_receipt r
                    JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id
                    WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.receipt_id
                      AND r.received_at < now() - make_interval(days => c.retention_days)) THEN
    RAISE EXCEPTION 'erasure: the content is not past its retention period' USING ERRCODE = '42501';
  END IF;
  NEW.db_user := session_user;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER content_erasure_guard BEFORE INSERT ON app.content_erasure
  FOR EACH ROW EXECUTE FUNCTION app.content_erasure_guard();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.content_erasure FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.content_erasure FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.content_hold FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

-- Content cannot go missing without a record, whoever updates the table. Checked at commit, so either statement may come first.
CREATE FUNCTION app.erasure_recorded() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM app.content_erasure e WHERE e.tenant_id = NEW.tenant_id AND e.receipt_id = NEW.id AND e.at = now()) THEN
    RAISE EXCEPTION 'receipt: erasing content needs a recorded erasure' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER erasure_recorded AFTER UPDATE OF body ON app.inbound_receipt
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.erasure_recorded();

-- Shortening retention destroys content early, so the platform login may only lengthen it.
CREATE FUNCTION app.retention_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.retention_days < OLD.retention_days AND current_user = 'mr_platform' THEN
    RAISE EXCEPTION 'connection: shortening retention needs the database owner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER retention_guard BEFORE UPDATE OF retention_days ON app.inbound_connection
  FOR EACH ROW EXECUTE FUNCTION app.retention_guard();

CREATE FUNCTION app.purge_expired_content(p_batch integer) RETURNS integer LANGUAGE sql
SET search_path = pg_catalog
AS $$
  WITH due AS (
    SELECT r.tenant_id, r.id FROM app.inbound_receipt r
    JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id
    WHERE r.has_body AND r.received_at < now() - make_interval(days => c.retention_days)
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = r.tenant_id AND h.receipt_id = r.id AND h.released_at IS NULL)
    ORDER BY r.received_at LIMIT p_batch
    FOR UPDATE OF r SKIP LOCKED
  ), erased AS (
    UPDATE app.inbound_receipt r SET body = NULL FROM due d WHERE r.tenant_id = d.tenant_id AND r.id = d.id
    RETURNING r.tenant_id, r.id
  ), logged AS (
    INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, db_user) SELECT tenant_id, id, 'expired', session_user FROM erased
    RETURNING 1
  )
  SELECT count(*)::integer FROM logged
$$;

-- Erasure on a person's request, by an authenticated operator.
CREATE FUNCTION app.erase_content(p_tenant uuid, p_receipt uuid, p_operator uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, operator, db_user, reason)
  VALUES (p_tenant, p_receipt, 'request', p_operator, session_user, p_reason);
  UPDATE app.inbound_receipt SET body = NULL WHERE tenant_id = p_tenant AND id = p_receipt;
END
$$;

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('interaction.received', 1, 'BC-03', 'interaction', 'confidential', 'mr_ingress');

RESET ROLE;

REVOKE ALL ON app.inbound_connection, app.inbound_receipt FROM PUBLIC;
GRANT SELECT (tenant_id, id, channel, secret_ref, max_per_minute, state) ON app.inbound_connection TO mr_ingress;
GRANT SELECT (tenant_id, id, channel, label, max_per_minute, retention_days, state, created_at, revoked_at) ON app.inbound_connection TO mr_app;
GRANT SELECT (tenant_id, id, retention_days) ON app.inbound_connection TO mr_maintenance;
GRANT SELECT (tenant_id, id, connection_id, received_at, has_body), UPDATE (body) ON app.inbound_receipt TO mr_maintenance, mr_platform;
REVOKE ALL ON app.content_hold, app.content_erasure FROM PUBLIC;
GRANT SELECT ON app.content_hold, app.content_erasure TO mr_app;
GRANT SELECT (tenant_id, receipt_id, released_at) ON app.content_hold TO mr_maintenance;
GRANT SELECT (tenant_id, receipt_id, at) ON app.content_erasure TO mr_maintenance;
GRANT INSERT (tenant_id, receipt_id, cause, db_user) ON app.content_erasure TO mr_maintenance;
GRANT SELECT, INSERT (tenant_id, receipt_id, operator, db_user, reason), UPDATE (released_at, released_by) ON app.content_hold TO mr_platform;
GRANT SELECT, INSERT (tenant_id, receipt_id, cause, operator, db_user, reason) ON app.content_erasure TO mr_platform;
REVOKE ALL ON FUNCTION app.purge_expired_content(integer), app.erase_content(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.purge_expired_content(integer) TO mr_maintenance;
GRANT EXECUTE ON FUNCTION app.erase_content(uuid, uuid, uuid, text) TO mr_platform;
GRANT SELECT, INSERT (tenant_id, channel, label, secret_ref, max_per_minute, retention_days), UPDATE (label, secret_ref, max_per_minute, retention_days, state)
  ON app.inbound_connection TO mr_platform;
GRANT SELECT, INSERT (tenant_id, connection_id, provider_message_id, body_sha256, content_type, body, signed_at, secret_slot,
  normalization_version, status, reason, correlation_id) ON app.inbound_receipt TO mr_ingress;
-- content is not readable by the application role until a consumer that needs it exists
GRANT SELECT (tenant_id, id, connection_id, provider_message_id, body_sha256, content_type, signed_at, normalization_version,
  status, reason, correlation_id, received_at) ON app.inbound_receipt TO mr_app;
GRANT SELECT ON events.event_type, events.subscription TO mr_ingress;
GRANT SELECT, INSERT (tenant_id, type, version, aggregate_type, aggregate_id, aggregate_version, correlation_id, causation_id,
  occurred_at, data) ON app.event TO mr_ingress;
GRANT SELECT, INSERT (tenant_id, consumer, event_id, seq, ordering_key) ON app.event_delivery TO mr_ingress; -- SELECT also serves the backlog limit

COMMIT;
