-- migration: 001_developer
-- domain: developer
-- purpose: Phase 29. API clients (service principals of one workspace, scoped by ordinary roles), request limits and a
--   content-free request log, outbound webhooks and their deliveries. No second identity or permission system.
-- compatibility: expand
-- recovery: forward-only: drop the webhook_fan_out trigger on app.event
-- tenant-impact: medium
-- security-review: not yet reviewed. SECURITY DEFINER functions create principals and memberships and authenticate keys.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires identity 006, events 001, commercial 002, regions 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('developer.read',   'See API clients, webhook addresses and deliveries', false),
  ('developer.manage', 'Create and revoke API clients and webhook addresses', true);
INSERT INTO identity.role (name) VALUES ('api_case_reader'), ('api_case_writer');
INSERT INTO identity.role_permission (role, permission) VALUES
  ('tenant_admin', 'developer.read'), ('tenant_admin', 'developer.manage'),
  ('api_case_reader', 'support.read'), ('api_case_writer', 'support.read'), ('api_case_writer', 'support.work');

INSERT INTO commercial.entitlement_kind (key, kind, enforceable, unit, counted)
VALUES ('api_requests', 'period', false, 'request', 'an authenticated API request is admitted');

SET ROLE mr_owner;

CREATE TABLE app.api_client (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  principal_id    uuid        NOT NULL UNIQUE REFERENCES identity.principal (id),
  name            text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  scopes          text[]      NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['cases.read', 'cases.write']),
  rate_per_minute integer     NOT NULL DEFAULT 120 CHECK (rate_per_minute BETWEEN 1 AND 600),
  created_by      uuid        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.api_window ( -- requests per client per minute, shared by every API process
  tenant_id uuid        NOT NULL,
  client_id uuid        NOT NULL,
  minute    timestamptz NOT NULL,
  used      integer     NOT NULL,
  PRIMARY KEY (tenant_id, client_id, minute)
);

CREATE TABLE app.api_request ( -- who asked for what and how it ended; never a body
  tenant_id  uuid        NOT NULL,
  id         uuid        NOT NULL,
  client_id  uuid        NOT NULL,
  method     text        NOT NULL CHECK (method IN ('GET', 'POST')),
  route      text        NOT NULL CHECK (length(route) <= 80),
  status     integer     NOT NULL CHECK (status BETWEEN 100 AND 599),
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX api_request_age ON app.api_request (at);

-- What leaves, by allowlist: the public name and the only fields of the internal event that go with it.
CREATE TABLE platform.public_event (
  type        text    NOT NULL,
  version     integer NOT NULL,
  public_type text    NOT NULL,
  fields      text[]  NOT NULL,
  PRIMARY KEY (type, version)
);
INSERT INTO platform.public_event VALUES
  ('interaction.received', 1, 'message.received', '{receiptId,connectionId,channel}'),
  ('interaction.received', 2, 'message.received', '{receiptId,connectionId,channel}'),
  ('operation.state_changed', 1, 'action.state_changed', '{operationId,operation,state,evidence}'),
  ('workflow.run_finished', 1, 'workflow.finished', '{runId,state,code}');

CREATE TABLE app.webhook_endpoint (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  url            text        NOT NULL CHECK (url ~ '^https://[^\s@#]+$' AND length(url) <= 408), -- a regex repetition stops at 255
  events         text[]      NOT NULL CHECK (cardinality(events) > 0
                   AND events <@ ARRAY['message.received', 'action.state_changed', 'workflow.finished']),
  state          text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'paused', 'removed')),
  secret_version integer     NOT NULL DEFAULT 1,
  previous_until timestamptz, -- while set and in the future, deliveries are signed with the previous secret too
  failures       integer     NOT NULL DEFAULT 0, -- exhausted deliveries in a row
  created_by     uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.webhook_delivery (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  endpoint_id  uuid        NOT NULL,
  event_id     uuid        NOT NULL,
  type         text        NOT NULL,
  body         jsonb       NOT NULL,
  state        text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'delivered', 'exhausted', 'cancelled')),
  attempts     integer     NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  last_status  integer,
  last_code    text        CHECK (length(last_code) <= 40),
  created_at   timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, endpoint_id, event_id),
  FOREIGN KEY (tenant_id, endpoint_id) REFERENCES app.webhook_endpoint (tenant_id, id)
);
CREATE INDEX webhook_delivery_due ON app.webhook_delivery (next_at) WHERE state = 'pending';

RESET ROLE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['api_client', 'api_window', 'api_request', 'webhook_endpoint', 'webhook_delivery'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END
$$;
CREATE POLICY readable ON app.api_client FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('developer.read') IN ('ALLOW', 'REQUIRE_STEP_UP'));
CREATE POLICY own_log ON app.api_request TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.webhook_endpoint FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('developer.read') = 'ALLOW');
CREATE POLICY managed_insert ON app.webhook_endpoint FOR INSERT TO mr_app
  WITH CHECK (tenant_id = app.current_tenant() AND app.decide('developer.manage') = 'ALLOW');
CREATE POLICY managed_update ON app.webhook_endpoint FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('developer.manage') = 'ALLOW')
  WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY readable ON app.webhook_delivery FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('developer.read') = 'ALLOW');
-- the worker delivers and removes for every workspace; without these it sees no rows and says nothing
CREATE POLICY delivery ON app.webhook_endpoint TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY delivery ON app.webhook_delivery TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY removal ON app.api_request TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY removal ON app.api_window TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY replayed ON app.webhook_delivery FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('developer.manage') = 'ALLOW')
  WITH CHECK (tenant_id = app.current_tenant() AND state = 'pending');

GRANT SELECT ON app.api_client, app.webhook_endpoint, app.webhook_delivery, app.api_request TO mr_app;
GRANT INSERT (tenant_id, id, client_id, method, route, status) ON app.api_request TO mr_app;
GRANT INSERT (tenant_id, url, events, created_by) ON app.webhook_endpoint TO mr_app;
GRANT UPDATE (state, events, secret_version, previous_until, failures) ON app.webhook_endpoint TO mr_app;
GRANT UPDATE (state, attempts, next_at) ON app.webhook_delivery TO mr_app;
GRANT SELECT, UPDATE ON app.webhook_endpoint, app.webhook_delivery TO mr_maintenance;
GRANT DELETE ON app.webhook_delivery, app.api_request, app.api_window TO mr_maintenance;
GRANT SELECT ON app.api_request, app.api_window TO mr_maintenance;

CREATE FUNCTION app.webhook_endpoint_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT coalesce((platform.profile_of(NEW.tenant_id)).external_delivery, true) THEN
      RAISE EXCEPTION 'residency: this workspace may not deliver events outside' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('developer:' || NEW.tenant_id, 0));
    IF (SELECT count(*) FROM app.webhook_endpoint e WHERE e.tenant_id = NEW.tenant_id AND e.state <> 'removed') >= 10 THEN
      RAISE EXCEPTION 'webhooks: ten addresses at most' USING ERRCODE = '53400';
    END IF;
    NEW.state := 'active'; NEW.secret_version := 1; NEW.failures := 0; NEW.previous_until := NULL;
    RETURN NEW;
  END IF;
  IF OLD.state = 'removed' THEN
    RAISE EXCEPTION 'webhooks: a removed address stays removed' USING ERRCODE = '55000';
  END IF;
  IF NEW.secret_version NOT IN (OLD.secret_version, OLD.secret_version + 1) THEN
    RAISE EXCEPTION 'webhooks: secrets rotate one step' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'removed' THEN
    UPDATE app.webhook_delivery SET state = 'cancelled'
      WHERE tenant_id = OLD.tenant_id AND endpoint_id = OLD.id AND state = 'pending';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.webhook_endpoint FOR EACH ROW EXECUTE FUNCTION app.webhook_endpoint_guard();

-- The delivery is written in the transaction of the event, so neither exists without the other.
CREATE FUNCTION app.webhook_fan_out() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.webhook_delivery (tenant_id, endpoint_id, event_id, type, body)
  SELECT NEW.tenant_id, e.id, NEW.id, p.public_type,
         jsonb_build_object('id', NEW.id, 'type', p.public_type, 'version', 1, 'occurredAt', NEW.occurred_at,
           'data', coalesce((SELECT jsonb_object_agg(d.key, d.value) FROM jsonb_each(NEW.data) d WHERE d.key = ANY (p.fields)),
                            '{}'::jsonb))
  FROM platform.public_event p
  JOIN app.webhook_endpoint e ON e.tenant_id = NEW.tenant_id AND e.state = 'active' AND p.public_type = ANY (e.events)
  WHERE p.type = NEW.type AND p.version = NEW.version
    AND coalesce((platform.profile_of(NEW.tenant_id)).external_delivery, true);
  RETURN NULL;
END
$$;
CREATE TRIGGER webhook_fan_out AFTER INSERT ON app.event FOR EACH ROW EXECUTE FUNCTION app.webhook_fan_out();

-- A client is a service principal, a member of this workspace only, holding the roles of its scopes. The creator cannot
-- give what they do not hold themselves. The database never sees the key, only its SHA-256.
CREATE FUNCTION app.create_api_client(p_name text, p_scopes text[], p_hash text, p_days integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  who uuid;
  member uuid;
  client uuid;
BEGIN
  PERFORM app.require('developer.manage');
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 THEN
    RAISE EXCEPTION 'api client: a key lives 1 to 366 days' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_scopes) s
             JOIN identity.role_permission rp ON rp.role = CASE s WHEN 'cases.read' THEN 'api_case_reader' ELSE 'api_case_writer' END
             WHERE app.decide(rp.permission) <> 'ALLOW') THEN
    RAISE EXCEPTION 'api client: more than you hold yourself' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('developer:' || t, 0));
  IF (SELECT count(*) FROM app.api_client c WHERE c.tenant_id = t AND c.revoked_at IS NULL) >= 20 THEN
    RAISE EXCEPTION 'api client: twenty at most' USING ERRCODE = '53400';
  END IF;
  INSERT INTO identity.principal (kind) VALUES ('service') RETURNING id INTO who;
  INSERT INTO app.membership (tenant_id, principal_id) VALUES (t, who) RETURNING id INTO member;
  UPDATE app.membership SET status = 'active' WHERE tenant_id = t AND id = member;
  INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by)
    SELECT t, member, CASE s WHEN 'cases.read' THEN 'api_case_reader' ELSE 'api_case_writer' END, app.current_member()
    FROM unnest(p_scopes) s;
  INSERT INTO app.api_client (tenant_id, principal_id, name, scopes, created_by)
    VALUES (t, who, p_name, p_scopes, app.current_principal()) RETURNING id INTO client;
  INSERT INTO identity.service_credential (principal_id, secret_hash, label, expires_at)
    VALUES (who, p_hash, p_name, now() + make_interval(days => p_days));
  RETURN client;
END
$$;

-- A second key beside the first (two at most), so a caller can switch without a gap; p_retire ends the older ones.
CREATE FUNCTION app.rotate_api_key(p_client uuid, p_hash text, p_days integer, p_retire boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c app.api_client;
BEGIN
  PERFORM app.require('developer.manage');
  SELECT * INTO c FROM app.api_client WHERE tenant_id = app.current_tenant() AND id = p_client AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 THEN
    RAISE EXCEPTION 'api client: no such live client, or a bad lifetime' USING ERRCODE = '22023';
  END IF;
  IF p_retire THEN
    UPDATE identity.service_credential SET revoked_at = now() WHERE principal_id = c.principal_id AND revoked_at IS NULL;
  END IF;
  INSERT INTO identity.service_credential (principal_id, secret_hash, label, expires_at)
    VALUES (c.principal_id, p_hash, c.name, now() + make_interval(days => p_days));
END
$$;

CREATE FUNCTION app.revoke_api_client(p_client uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c app.api_client;
BEGIN
  PERFORM app.require('developer.manage');
  SELECT * INTO c FROM app.api_client WHERE tenant_id = app.current_tenant() AND id = p_client AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE identity.service_credential SET revoked_at = now() WHERE principal_id = c.principal_id AND revoked_at IS NULL;
  UPDATE app.membership SET status = 'revoked' WHERE tenant_id = c.tenant_id AND principal_id = c.principal_id;
  UPDATE identity.principal SET state = 'disabled' WHERE id = c.principal_id;
  UPDATE app.api_client SET revoked_at = now() WHERE tenant_id = c.tenant_id AND id = c.id;
END
$$;

-- Who a key belongs to; nothing for a key that is unknown, expired, revoked, or whose client or membership has ended.
CREATE FUNCTION app.api_authenticate(p_hash text)
RETURNS TABLE (tenant_id uuid, client_id uuid, principal_id uuid, scopes text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.tenant_id, c.id, c.principal_id, c.scopes
  FROM identity.service_credential k
  JOIN identity.principal p ON p.id = k.principal_id AND p.kind = 'service' AND p.state = 'active'
  JOIN app.api_client c ON c.principal_id = p.id AND c.revoked_at IS NULL
  JOIN app.membership m ON m.tenant_id = c.tenant_id AND m.principal_id = p.id AND m.status = 'active'
  WHERE k.secret_hash = p_hash AND k.revoked_at IS NULL AND k.expires_at > now()
$$;

-- Admits or refuses one request, and meters an admitted one. Run inside the client's tenant transaction.
CREATE FUNCTION app.api_admit(p_client uuid, p_request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  allowed integer;
  n integer;
BEGIN
  SELECT c.rate_per_minute INTO allowed FROM app.api_client c WHERE c.tenant_id = t AND c.id = p_client AND c.revoked_at IS NULL;
  IF allowed IS NULL THEN RETURN false; END IF;
  INSERT INTO app.api_window AS w (tenant_id, client_id, minute, used) VALUES (t, p_client, date_trunc('minute', now()), 1)
    ON CONFLICT (tenant_id, client_id, minute) DO UPDATE SET used = w.used + 1 RETURNING used INTO n;
  IF n > allowed THEN RETURN false; END IF;
  PERFORM commercial.record_usage(t, 'api_requests', 1, p_request::text, true);
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION app.create_api_client(text, text[], text, integer), app.rotate_api_key(uuid, text, integer, boolean),
  app.revoke_api_client(uuid), app.api_authenticate(text), app.api_admit(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.create_api_client(text, text[], text, integer), app.rotate_api_key(uuid, text, integer, boolean),
  app.revoke_api_client(uuid), app.api_admit(uuid, uuid) TO mr_app;
GRANT EXECUTE ON FUNCTION app.api_authenticate(text) TO mr_ingress;

COMMIT;
