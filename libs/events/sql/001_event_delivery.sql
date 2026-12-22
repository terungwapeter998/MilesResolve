-- migration: 001_event_delivery
-- domain: platform kernel
-- purpose: transactional outbox with per-consumer delivery records (ADR-004): retry, parking, redrive, tenant-scoped
-- compatibility: expand
-- recovery: reversible: drop schema events, the three app tables and role mr_relay; nothing older refers to them
-- tenant-impact: high
-- security-review: Phase 8 architecture design; mr_relay and mr_platform read delivery keys of every tenant; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- index-lock-ack: every index is on a table created in this migration and still empty
-- Applied as a superuser after identity 005. One transaction: all or nothing.

BEGIN;

CREATE ROLE mr_relay LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

CREATE SCHEMA events AUTHORIZATION mr_owner;
REVOKE ALL ON SCHEMA events FROM PUBLIC;
GRANT USAGE ON SCHEMA events TO mr_app, mr_relay, mr_platform;
GRANT USAGE ON SCHEMA app, platform, identity TO mr_relay, mr_platform;

SET ROLE mr_owner;

-- Global catalogues (no tenant data). Changed only by migration.
CREATE TABLE events.event_type (
  type           text    NOT NULL CHECK (type ~ '^[a-z_]+[.][a-z_]+$'),
  version        integer NOT NULL CHECK (version >= 1),
  owner          text    NOT NULL,
  category       text    NOT NULL CHECK (category IN ('domain', 'integration', 'interaction', 'technical')),
  classification text    NOT NULL CHECK (classification IN ('public', 'internal', 'confidential', 'restricted')),
  publisher_role name    NOT NULL,
  PRIMARY KEY (type, version)
);
CREATE TABLE events.subscription (
  consumer text    NOT NULL CHECK (consumer ~ '^[a-z][a-z0-9_.-]{2,63}$'),
  type     text    NOT NULL,
  ordered  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (consumer, type)
);

CREATE TABLE app.event (
  tenant_id         uuid        NOT NULL REFERENCES platform.tenant (id),
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  seq               bigint      GENERATED ALWAYS AS IDENTITY,
  type              text        NOT NULL,
  version           integer     NOT NULL,
  category          text        NOT NULL,
  producer          text        NOT NULL,
  aggregate_type    text        NOT NULL CHECK (aggregate_type ~ '^[a-z_]{1,40}$'),
  aggregate_id      uuid        NOT NULL,
  aggregate_version bigint      CHECK (aggregate_version >= 1),
  correlation_id    uuid        NOT NULL,
  causation_id      uuid,
  depth             smallint    NOT NULL CHECK (depth BETWEEN 0 AND 8), -- stops event chains that feed themselves
  occurred_at       timestamptz NOT NULL,
  recorded_at       timestamptz NOT NULL DEFAULT now(),
  data              jsonb       NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 8192),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, aggregate_type, aggregate_id, type, aggregate_version),
  FOREIGN KEY (tenant_id, causation_id) REFERENCES app.event (tenant_id, id)
);

CREATE TABLE app.event_delivery (
  tenant_id       uuid        NOT NULL,
  consumer        text        NOT NULL,
  event_id        uuid        NOT NULL,
  seq             bigint      NOT NULL,
  ordering_key    text,
  state           text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'processed', 'parked', 'skipped')),
  attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at    timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_error      text        CHECK (last_error ~ '^[A-Za-z0-9_]{1,40}$'),
  first_failed_at timestamptz,
  last_failed_at  timestamptz,
  processed_at    timestamptz,
  PRIMARY KEY (tenant_id, consumer, event_id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES app.event (tenant_id, id)
);
CREATE INDEX event_delivery_due ON app.event_delivery (tenant_id, available_at, seq) WHERE state = 'pending';
CREATE INDEX event_delivery_order ON app.event_delivery (tenant_id, consumer, ordering_key, seq)
  WHERE ordering_key IS NOT NULL AND state IN ('pending', 'parked');

CREATE TABLE app.event_replay (
  tenant_id      uuid        NOT NULL,
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  consumer       text        NOT NULL,
  event_id       uuid        NOT NULL,
  action         text        NOT NULL CHECK (action IN ('redrive', 'skip')),
  operator       uuid        NOT NULL,
  db_user        text        NOT NULL,
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  prior_attempts integer     NOT NULL,
  prior_error    text,
  at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, consumer, event_id) REFERENCES app.event_delivery (tenant_id, consumer, event_id)
);

ALTER TABLE app.event ENABLE ROW LEVEL SECURITY;           ALTER TABLE app.event FORCE ROW LEVEL SECURITY;
ALTER TABLE app.event_delivery ENABLE ROW LEVEL SECURITY;  ALTER TABLE app.event_delivery FORCE ROW LEVEL SECURITY;
ALTER TABLE app.event_replay ENABLE ROW LEVEL SECURITY;    ALTER TABLE app.event_replay FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.event TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.event_delivery TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.event_replay TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY relay_keys ON app.event_delivery TO mr_relay USING (true) WITH CHECK (true);
CREATE POLICY operator_redrive ON app.event_delivery TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY operator_log ON app.event_replay TO mr_platform USING (true) WITH CHECK (true);
-- identity's operator list has forced row security; without this the redrive check would see nobody and refuse everyone
CREATE POLICY operator_lookup ON identity.platform_role FOR SELECT TO mr_platform USING (true);
CREATE POLICY operator_session_lookup ON identity.session FOR SELECT TO mr_platform USING (true);

CREATE FUNCTION events.append_only() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION '%: rows are never changed or removed', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.event FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.event_replay FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.event FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.event_replay FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON app.event_delivery FOR EACH STATEMENT EXECUTE FUNCTION events.append_only();

-- An operator is whoever presents a live, second-factor session of an active platform operator. The session id and secret are
-- set for the transaction (platform.session_id, platform.session_secret); only the secret's digest is stored.
CREATE FUNCTION events.authenticate_operator(p_operator uuid) RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  sid    text := current_setting('platform.session_id', true);
  secret text := current_setting('platform.session_secret', true);
BEGIN
  IF sid IS NULL OR sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR coalesce(secret, '') = ''
     OR NOT EXISTS (SELECT 1 FROM identity.session s
                    WHERE s.id = sid::uuid AND s.principal_id = p_operator AND s.assurance = 'mfa' AND s.revoked_at IS NULL
                      AND s.absolute_expires_at > now() AND s.last_seen_at + make_interval(secs => s.idle_seconds) > now()
                      AND s.current_hash = encode(sha256(convert_to(secret, 'UTF8')), 'hex')) THEN
    RAISE EXCEPTION 'operator: a live second-factor session of this operator is required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM identity.platform_role r
                 WHERE r.principal_id = p_operator AND r.role = 'operator' AND r.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'operator: not a platform operator' USING ERRCODE = '42501';
  END IF;
END
$$;

-- Every operator record is checked, however it is written: the operator is authenticated and the login is the true one.
CREATE FUNCTION events.operator_record() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM events.authenticate_operator(NEW.operator);
  NEW.db_user := session_user;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER operator_record BEFORE INSERT ON app.event_replay FOR EACH ROW EXECUTE FUNCTION events.operator_record();

CREATE FUNCTION events.accept_event() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  known events.event_type%ROWTYPE;
  parent_depth smallint;
BEGIN
  SELECT * INTO known FROM events.event_type t WHERE t.type = NEW.type AND t.version = NEW.version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'event: unknown type or version' USING ERRCODE = '22023';
  END IF;
  IF current_user <> known.publisher_role THEN
    RAISE EXCEPTION 'event: this role does not publish %', NEW.type USING ERRCODE = '42501';
  END IF;
  NEW.producer := known.owner;
  NEW.category := known.category;
  NEW.recorded_at := now();
  NEW.depth := 0;
  IF NEW.causation_id IS NOT NULL THEN
    SELECT e.depth INTO parent_depth FROM app.event e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.causation_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'event: the causing event does not exist in this tenant' USING ERRCODE = '23503';
    END IF;
    NEW.depth := parent_depth + 1;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER accept_event BEFORE INSERT ON app.event FOR EACH ROW EXECUTE FUNCTION events.accept_event();

CREATE FUNCTION events.fan_out() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.event_delivery (tenant_id, consumer, event_id, seq, ordering_key)
  SELECT NEW.tenant_id, s.consumer, NEW.id, NEW.seq,
         CASE WHEN s.ordered THEN NEW.aggregate_type || ':' || NEW.aggregate_id::text END
  FROM events.subscription s WHERE s.type = NEW.type;
  RETURN NULL;
END
$$;
CREATE TRIGGER fan_out AFTER INSERT ON app.event FOR EACH ROW EXECUTE FUNCTION events.fan_out();

CREATE FUNCTION events.delivery_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'delivery: created only with its event' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'delivery: rows are never removed' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.consumer IS DISTINCT FROM OLD.consumer
     OR NEW.event_id IS DISTINCT FROM OLD.event_id OR NEW.seq IS DISTINCT FROM OLD.seq
     OR NEW.ordering_key IS DISTINCT FROM OLD.ordering_key OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'delivery: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state IN ('processed', 'skipped') THEN
    RAISE EXCEPTION 'delivery: % is final', OLD.state USING ERRCODE = '55000';
  END IF;
  -- a parked delivery leaves that state only through an operator's recorded action
  IF OLD.state = 'parked' AND current_user <> 'mr_platform' THEN
    RAISE EXCEPTION 'delivery: parked, needs an operator' USING ERRCODE = '42501';
  END IF;
  IF OLD.state = 'parked' AND NEW.state IS DISTINCT FROM OLD.state AND NOT EXISTS (
       SELECT 1 FROM app.event_replay r WHERE r.tenant_id = OLD.tenant_id AND r.consumer = OLD.consumer AND r.event_id = OLD.event_id
         AND r.at = now() AND NEW.state = CASE r.action WHEN 'redrive' THEN 'pending' ELSE 'skipped' END) THEN
    RAISE EXCEPTION 'delivery: leaving parked needs a recorded action' USING ERRCODE = '42501';
  END IF;
  IF OLD.state = 'pending' AND NEW.state = 'skipped' THEN
    RAISE EXCEPTION 'delivery: skipping needs an operator' USING ERRCODE = '42501';
  END IF;
  IF NEW.state = 'processed' AND OLD.state <> 'processed' AND current_user <> 'mr_app' THEN
    RAISE EXCEPTION 'delivery: only the consuming transaction marks work processed' USING ERRCODE = '42501';
  END IF;
  IF NEW.last_error IS DISTINCT FROM OLD.last_error AND NEW.last_error IS NOT NULL THEN
    NEW.first_failed_at := coalesce(OLD.first_failed_at, now());
    NEW.last_failed_at := now();
  END IF;
  NEW.processed_at := CASE WHEN NEW.state = 'processed' THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER delivery_guard BEFORE INSERT OR UPDATE OR DELETE ON app.event_delivery
  FOR EACH ROW EXECUTE FUNCTION events.delivery_guard();

-- Claim due work: keys only. Each tenant gets at most p_per_tenant rows of a batch, taken in turns, so a tenant with a large
-- backlog cannot shut others out. Suspended tenants are left waiting. The attempt and lease commit with the claim.
CREATE FUNCTION events.claim(p_consumers text[], p_batch integer, p_per_tenant integer, p_lease_seconds integer)
RETURNS TABLE (tenant_id uuid, consumer text, event_id uuid, attempts integer)
LANGUAGE sql SET search_path = pg_catalog
AS $$
  WITH ready AS (
    -- each tenant's next few rows from the index, so the cost follows the number of tenants, not the size of the backlog
    SELECT n.tenant_id, n.consumer, n.event_id, n.seq, n.turn
    FROM platform.tenant t
    CROSS JOIN LATERAL (
      SELECT d.tenant_id, d.consumer, d.event_id, d.seq, row_number() OVER (ORDER BY d.available_at, d.seq) AS turn
      FROM app.event_delivery d
      WHERE d.tenant_id = t.id AND d.state = 'pending' AND d.available_at <= now() AND d.consumer = ANY (p_consumers)
        AND (d.ordering_key IS NULL OR NOT EXISTS (
              SELECT 1 FROM app.event_delivery e
              WHERE e.tenant_id = d.tenant_id AND e.consumer = d.consumer AND e.ordering_key = d.ordering_key
                AND e.seq < d.seq AND e.state IN ('pending', 'parked')))
      ORDER BY d.available_at, d.seq
      LIMIT p_per_tenant
    ) n
    WHERE t.state = 'active'
  ), picked AS (
    -- candidates are locked one by one through the primary key; one that another relay holds is passed over
    SELECT l.tenant_id, l.consumer, l.event_id
    FROM (SELECT * FROM ready ORDER BY turn, seq) r
    CROSS JOIN LATERAL (
      SELECT d.tenant_id, d.consumer, d.event_id FROM app.event_delivery d
      WHERE d.tenant_id = r.tenant_id AND d.consumer = r.consumer AND d.event_id = r.event_id
        AND d.state = 'pending' AND d.available_at <= now()
      FOR UPDATE SKIP LOCKED
    ) l
    LIMIT p_batch
  )
  UPDATE app.event_delivery d
  SET attempts = d.attempts + 1, available_at = now() + make_interval(secs => p_lease_seconds)
  FROM picked p
  WHERE d.tenant_id = p.tenant_id AND d.consumer = p.consumer AND d.event_id = p.event_id
  RETURNING d.tenant_id, d.consumer, d.event_id, d.attempts
$$;

-- Redrive or skip a parked delivery. Both are recorded. A parked delivery never committed its effect, so a redrive repeats nothing.
CREATE FUNCTION events.resolve_parked(p_tenant uuid, p_consumer text, p_event uuid, p_action text, p_operator uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  d record;
BEGIN
  SELECT x.attempts, x.last_error, x.state INTO d FROM app.event_delivery x
    WHERE x.tenant_id = p_tenant AND x.consumer = p_consumer AND x.event_id = p_event FOR UPDATE;
  IF NOT FOUND OR d.state <> 'parked' THEN
    RAISE EXCEPTION 'redrive: no parked delivery' USING ERRCODE = '55000';
  END IF;
  INSERT INTO app.event_replay (tenant_id, consumer, event_id, action, operator, db_user, reason, prior_attempts, prior_error)
  VALUES (p_tenant, p_consumer, p_event, p_action, p_operator, session_user, p_reason, d.attempts, d.last_error);
  UPDATE app.event_delivery x
  SET state = CASE p_action WHEN 'redrive' THEN 'pending' ELSE 'skipped' END, attempts = 0, available_at = now()
  WHERE x.tenant_id = p_tenant AND x.consumer = p_consumer AND x.event_id = p_event;
END
$$;

RESET ROLE;

REVOKE ALL ON events.event_type, events.subscription, app.event, app.event_delivery, app.event_replay FROM PUBLIC;
REVOKE ALL ON FUNCTION events.claim(text[], integer, integer, integer),
  events.resolve_parked(uuid, text, uuid, text, uuid, text) FROM PUBLIC;
GRANT SELECT ON events.event_type, events.subscription TO mr_app, mr_platform;
GRANT SELECT ON app.event TO mr_app;
GRANT SELECT, INSERT (tenant_id, consumer, event_id, seq, ordering_key), UPDATE (state) ON app.event_delivery TO mr_app;
GRANT SELECT (tenant_id, consumer, event_id, seq, ordering_key, state, attempts, available_at, created_at, last_error, first_failed_at, last_failed_at),
  UPDATE (state, attempts, available_at, last_error) ON app.event_delivery TO mr_relay;
GRANT SELECT (id, state) ON platform.tenant TO mr_relay;
GRANT SELECT (tenant_id, consumer, event_id, state, attempts, last_error, first_failed_at, last_failed_at),
  UPDATE (state, attempts, available_at) ON app.event_delivery TO mr_platform;
GRANT SELECT, INSERT (tenant_id, consumer, event_id, action, operator, db_user, reason, prior_attempts, prior_error)
  ON app.event_replay TO mr_platform;
GRANT SELECT (principal_id, role, revoked_at) ON identity.platform_role TO mr_platform;
GRANT SELECT (id, principal_id, assurance, last_seen_at, idle_seconds, absolute_expires_at, revoked_at, current_hash)
  ON identity.session TO mr_platform;
REVOKE ALL ON FUNCTION events.authenticate_operator(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION events.authenticate_operator(uuid) TO mr_platform;
GRANT EXECUTE ON FUNCTION events.claim(text[], integer, integer, integer) TO mr_relay;
GRANT EXECUTE ON FUNCTION events.resolve_parked(uuid, text, uuid, text, uuid, text) TO mr_platform;

COMMIT;
