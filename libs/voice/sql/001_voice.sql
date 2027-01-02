-- migration: 001_voice
-- domain: voice
-- purpose: MR-VCE Phase 1. Foundations for voice: provider and language registries, per-workspace enablement, voice
--   sessions and their lifecycle, provider events, turn metadata, language decisions, handover, operation correlation and
--   campaign identity. No carrier, audio, transcript or recording is stored or called.
-- compatibility: expand
-- recovery: forward-only: disable with platform.voice_enable(..., false, ...); nothing is on until an operator turns it on
-- tenant-impact: low
-- security-review: not yet reviewed. SECURITY DEFINER functions write every voice table; one is callable by mr_ingress.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires regions 001, developer 002, governance 001, commercial 001, ledger 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('voice.read',    'See voice sessions, handovers and campaigns', false),
  ('voice.operate', 'Open, control and hand over voice sessions', false);
INSERT INTO identity.role_permission (role, permission) VALUES
  ('tenant_admin', 'voice.read'), ('tenant_admin', 'voice.operate'),
  ('support_agent', 'voice.read'), ('support_agent', 'voice.operate'),
  ('support_manager', 'voice.read');

-- voice is one more channel of the existing consent and connection records, not a second set of them
ALTER TABLE app.contact_preference DROP CONSTRAINT contact_preference_channel_check;
ALTER TABLE app.contact_preference ADD CONSTRAINT contact_preference_channel_check
  CHECK (channel IN ('webhook', 'email', 'webchat', 'voice', 'any')) NOT VALID;
ALTER TABLE app.contact_preference VALIDATE CONSTRAINT contact_preference_channel_check;
ALTER TABLE app.inbound_connection DROP CONSTRAINT inbound_connection_channel_check;
ALTER TABLE app.inbound_connection ADD CONSTRAINT inbound_connection_channel_check
  CHECK (channel IN ('webhook', 'email', 'webchat', 'voice')) NOT VALID;
ALTER TABLE app.inbound_connection VALIDATE CONSTRAINT inbound_connection_channel_check;

-- workspace voice settings are versioned, approved and rolled back by the configuration platform
ALTER TABLE app.config_definition DROP CONSTRAINT config_definition_kind_check;
ALTER TABLE app.config_definition ADD CONSTRAINT config_definition_kind_check
  CHECK (kind IN ('workflow', 'sla_targets', 'policy_parameters', 'voice_policy')) NOT VALID;
ALTER TABLE app.config_definition VALIDATE CONSTRAINT config_definition_kind_check;

INSERT INTO commercial.entitlement_kind (key, kind, enforceable, unit, counted)
VALUES ('voice_sessions', 'period', false, 'session', 'a voice session that connected has ended');

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('voice.session_changed', 1, 'voice', 'domain', 'confidential', 'mr_app');

-- ---- platform: what exists, what is qualified, who may use it. Written by an authenticated operator only ------------------
CREATE TABLE platform.voice_provider (
  code         text        PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_-]{1,40}$'),
  category     text        NOT NULL CHECK (category IN ('telephony', 'realtime_speech', 'speech_to_text', 'text_to_speech',
                           'language_identification', 'reasoning')),
  adapter      text        NOT NULL CHECK (length(adapter) BETWEEN 1 AND 60), -- code that speaks to it, with its version
  capabilities jsonb       NOT NULL CHECK (jsonb_typeof(capabilities) = 'object' AND octet_length(capabilities::text) <= 8192),
  regions      text[]      NOT NULL CHECK (cardinality(regions) > 0),
  state        text        NOT NULL DEFAULT 'disabled' CHECK (state IN ('disabled', 'enabled', 'suspended')),
  health       text        NOT NULL DEFAULT 'unknown' CHECK (health IN ('unknown', 'healthy', 'degraded', 'down')),
  health_at    timestamptz,
  changed_by   uuid        NOT NULL,
  reason       text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  changed_at   timestamptz NOT NULL DEFAULT now()
);

-- One row per judgement of one facet of one language with one provider model. The newest row stands.
CREATE TABLE platform.voice_language (
  seq           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  language      text        NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),     -- ISO 639; Nigerian Pidgin is pcm, not en
  locale        text        NOT NULL DEFAULT '' CHECK (locale ~ '^([A-Z]{2}|[0-9]{3})?$'),
  provider      text        NOT NULL REFERENCES platform.voice_provider (code),
  model_version text        NOT NULL CHECK (length(model_version) BETWEEN 1 AND 60),
  facet         text        NOT NULL CHECK (facet IN ('speech_to_text', 'text_to_speech', 'language_identification',
                            'conversation', 'code_switching', 'safety', 'domain_vocabulary')),
  status        text        NOT NULL CHECK (status IN ('declared', 'testing', 'qualified', 'suspended')),
  evidence      text        CHECK (length(evidence) <= 1000), -- where the measurements are
  limitations   text        CHECK (length(limitations) <= 1000),
  decided_by    uuid        NOT NULL,
  at            timestamptz NOT NULL DEFAULT now(),
  -- a provider's claim is "declared"; "qualified" needs something to point at
  CHECK (status <> 'qualified' OR length(btrim(coalesce(evidence, ''))) >= 20)
);

CREATE TABLE platform.voice_tenant (
  tenant_id      uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  enabled        boolean     NOT NULL,
  max_concurrent integer     NOT NULL CHECK (max_concurrent BETWEEN 0 AND 100000), -- this workspace's share, not a claim of capacity
  suspended      boolean     NOT NULL DEFAULT false,
  changed_by     uuid        NOT NULL,
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform.voice_transition (from_state text NOT NULL, to_state text NOT NULL, PRIMARY KEY (from_state, to_state));
INSERT INTO platform.voice_transition
SELECT f, t FROM (VALUES
  ('created',      ARRAY['initializing', 'cancelled', 'failed']),
  ('initializing', ARRAY['ringing', 'connected', 'terminating', 'failed', 'cancelled', 'unknown']),
  ('ringing',      ARRAY['connected', 'terminating', 'failed', 'cancelled', 'unknown']),
  ('connected',    ARRAY['active', 'terminating', 'failed', 'unknown']),
  ('active',       ARRAY['interrupted', 'transferring', 'terminating', 'failed', 'unknown']),
  ('interrupted',  ARRAY['active', 'transferring', 'terminating', 'failed', 'unknown']),
  ('transferring', ARRAY['active', 'terminating', 'completed', 'failed', 'unknown']),
  ('terminating',  ARRAY['completed', 'failed', 'unknown']),
  -- left only when someone, or the provider, says what actually happened
  ('unknown',      ARRAY['ringing', 'connected', 'active', 'completed', 'failed'])
) AS x (f, ts), LATERAL unnest(ts) AS t;

-- ---- workspace data ------------------------------------------------------------------------------------------------------
GRANT REFERENCES ON app.customer_entity, app.conversation, app.operation, platform.voice_provider TO mr_owner;
SET ROLE mr_owner;

CREATE TABLE app.voice_campaign (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  name       text        NOT NULL CHECK (length(btrim(name)) BETWEEN 3 AND 120),
  purpose    text        NOT NULL CHECK (purpose ~ '^[a-z0-9_.-]{2,60}$'), -- the consent purpose its contacts must hold
  status     text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'suspended', 'closed')), -- nothing runs yet
  created_by uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.voice_session (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  direction       text        NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  state           text        NOT NULL DEFAULT 'created' CHECK (state IN ('created', 'initializing', 'ringing', 'connected',
                              'active', 'interrupted', 'transferring', 'terminating', 'completed', 'failed', 'cancelled', 'unknown')),
  state_version   integer     NOT NULL DEFAULT 1,
  announced       integer     NOT NULL DEFAULT 0,  -- the state_version last published as an event
  provider        text        NOT NULL REFERENCES platform.voice_provider (code),
  provider_ref    text        CHECK (provider_ref ~ '^[A-Za-z0-9._:-]{4,128}$'),
  provider_sequence bigint,
  endpoint        text        CHECK (endpoint ~ '^\+[1-9][0-9]{6,14}$'), -- personal data: the other party's number, E.164
  customer_id     uuid,      -- who the caller is claimed or taken to be; a number proves nothing
  assurance       text        NOT NULL DEFAULT 'none' CHECK (assurance IN ('none', 'claimed')), -- no verification exists yet
  conversation_id uuid,
  campaign_id     uuid,
  recording       text        NOT NULL DEFAULT 'off' CHECK (recording = 'off'), -- there is no governed place to keep one
  request_key     text        NOT NULL CHECK (request_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  request_sha256  text        NOT NULL,
  correlation_id  uuid        NOT NULL DEFAULT gen_random_uuid(),
  end_reason      text        CHECK (end_reason ~ '^[a-z_]{2,40}$'),
  reconciliation  text        CHECK (length(reconciliation) <= 500),
  opened_by       uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  connected_at    timestamptz,
  progressed_at   timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, request_key),
  UNIQUE (tenant_id, provider, provider_ref), -- per workspace: one cannot collide with, or learn of, another's
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.conversation (tenant_id, id),
  FOREIGN KEY (tenant_id, campaign_id) REFERENCES app.voice_campaign (tenant_id, id),
  CHECK ((ended_at IS NOT NULL) = (state IN ('completed', 'failed', 'cancelled'))),
  CHECK (assurance = 'none' OR customer_id IS NOT NULL)
);
CREATE INDEX voice_session_open ON app.voice_session (tenant_id, progressed_at)
  WHERE state NOT IN ('completed', 'failed', 'cancelled');
CREATE INDEX voice_session_unannounced ON app.voice_session (tenant_id) WHERE announced < state_version;

-- The inbox: every verified provider event once, with what was done about it.
CREATE TABLE app.voice_provider_event (
  tenant_id   uuid        NOT NULL,
  provider    text        NOT NULL,
  event_id    text        NOT NULL CHECK (event_id ~ '^[A-Za-z0-9._:-]{4,128}$'),
  session_id  uuid        NOT NULL,
  type        text        NOT NULL CHECK (type IN ('ringing', 'answered', 'media_started', 'media_lost', 'media_resumed',
                          'transfer_started', 'transfer_completed', 'transfer_failed', 'ended', 'failed')),
  sequence    bigint,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  body_sha256 text        NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  result      text        NOT NULL CHECK (result IN ('applied', 'stale')),
  PRIMARY KEY (tenant_id, provider, event_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);

-- Who spoke, when, in what language, by which model. Never the words.
CREATE TABLE app.voice_turn (
  tenant_id     uuid        NOT NULL,
  session_id    uuid        NOT NULL,
  seq           integer     NOT NULL CHECK (seq >= 1),
  speaker       text        NOT NULL CHECK (speaker IN ('customer', 'agent', 'human', 'system')),
  language      text        CHECK (language ~ '^[a-z]{2,3}$'),
  provider      text,
  model_version text        CHECK (length(model_version) <= 60),
  agent         text        CHECK (agent ~ '^[a-z0-9_]{2,60}@[0-9]{1,4}$'),
  interrupted   boolean     NOT NULL DEFAULT false,
  at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, session_id, seq),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);

CREATE TABLE app.voice_language_decision (
  tenant_id    uuid        NOT NULL,
  session_id   uuid        NOT NULL,
  seq          integer     NOT NULL,
  language     text        NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
  outcome      text        NOT NULL CHECK (outcome IN ('selected', 'confirm', 'fallback', 'human')),
  source       text        NOT NULL CHECK (source IN ('explicit_request', 'profile_preference', 'confirmed_previous',
                           'tenant_record', 'speech_identification', 'conversation_behaviour', 'interaction_history',
                           'tenant_default', 'fallback_portfolio')),
  evidence     jsonb       NOT NULL CHECK (jsonb_typeof(evidence) = 'array' AND octet_length(evidence::text) <= 8192),
  reason       text        NOT NULL CHECK (reason ~ '^[a-z_]{2,60}$'),
  overrides    integer,    -- the decision this one corrects
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, session_id, seq),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);

CREATE TABLE app.voice_handover (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  session_id   uuid        NOT NULL,
  state        text        NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'accepted', 'completed', 'failed')),
  reason       text        NOT NULL CHECK (reason ~ '^[a-z_]{2,60}$'),
  queue        text        CHECK (length(queue) <= 60),
  requested_by uuid        NOT NULL,
  accepted_by  uuid,
  outcome      text        CHECK (outcome ~ '^[a-z_]{2,60}$'),
  requested_at timestamptz NOT NULL DEFAULT now(),
  accepted_at  timestamptz,
  ended_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);
CREATE UNIQUE INDEX voice_handover_open ON app.voice_handover (tenant_id, session_id) WHERE state IN ('requested', 'accepted');

-- Which business operation came out of which call. The operation, its approval and outcome stay where they are.
CREATE TABLE app.voice_operation (
  tenant_id    uuid        NOT NULL,
  session_id   uuid        NOT NULL,
  operation_id uuid        NOT NULL,
  linked_by    uuid        NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, session_id, operation_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);

RESET ROLE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_campaign', 'voice_session', 'voice_provider_event', 'voice_turn', 'voice_language_decision',
                           'voice_handover', 'voice_operation'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    -- read only: every write is one of the functions below
    EXECUTE format($p$CREATE POLICY readable ON app.%I FOR SELECT TO mr_app
      USING (tenant_id = app.current_tenant() AND app.decide('voice.read') IN ('ALLOW', 'REQUIRE_STEP_UP'))$p$, t);
    EXECUTE format('GRANT SELECT ON app.%I TO mr_app', t);
  END LOOP;
END
$$;

-- for the worker: the workspaces with something to announce, and counts by state. No numbers, no people.
GRANT SELECT (tenant_id, direction, state, state_version, announced) ON app.voice_session TO mr_maintenance;
CREATE POLICY counted ON app.voice_session FOR SELECT TO mr_maintenance USING (true);

-- ---- lifecycle -----------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.voice_session_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'voice: a session is never removed' USING ERRCODE = '55000';
  END IF;
  IF (NEW.tenant_id, NEW.id, NEW.direction, NEW.request_key, NEW.request_sha256, NEW.correlation_id)
     IS DISTINCT FROM (OLD.tenant_id, OLD.id, OLD.direction, OLD.request_key, OLD.request_sha256, OLD.correlation_id) THEN
    RAISE EXCEPTION 'voice: identity of a session does not change' USING ERRCODE = '55000';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    IF NOT EXISTS (SELECT 1 FROM platform.voice_transition x WHERE x.from_state = OLD.state AND x.to_state = NEW.state) THEN
      RAISE EXCEPTION 'voice: % does not become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
    NEW.state_version := OLD.state_version + 1;
    NEW.progressed_at := now();
    IF NEW.state IN ('connected', 'active') THEN NEW.connected_at := coalesce(OLD.connected_at, now()); END IF;
    IF NEW.state IN ('completed', 'failed', 'cancelled') THEN NEW.ended_at := now(); END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.voice_session FOR EACH ROW EXECUTE FUNCTION app.voice_session_guard();
CREATE TRIGGER sandbox_block BEFORE INSERT ON app.voice_session FOR EACH ROW EXECUTE FUNCTION app.sandbox_block();
CREATE TRIGGER zz_commercial_voice AFTER UPDATE OF state ON app.voice_session FOR EACH ROW
  WHEN (NEW.ended_at IS NOT NULL AND OLD.ended_at IS NULL AND NEW.connected_at IS NOT NULL)
  EXECUTE FUNCTION commercial.meter_row('voice_sessions');

-- The workspace's published production voice settings, or none.
CREATE FUNCTION app.voice_policy(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT v.compiled FROM app.config_definition c
  JOIN app.config_version v ON v.tenant_id = c.tenant_id AND v.config_id = c.id
   AND v.version = app.config_active(c.tenant_id, c.id, 'production')
  WHERE c.tenant_id = p_tenant AND c.kind = 'voice_policy' AND c.name = 'voice'
$$;

-- Everything that decides whether a call may be opened, in one place. Raises with the reason.
CREATE FUNCTION app.voice_admit(p_tenant uuid, p_direction text, p_provider text, p_customer uuid, p_self uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  grant_  platform.voice_tenant;
  policy  jsonb;
  hour    integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || p_tenant::text, 0)); -- so that a burst cannot pass the limit together
  SELECT * INTO grant_ FROM platform.voice_tenant t WHERE t.tenant_id = p_tenant;
  IF NOT FOUND OR NOT grant_.enabled THEN
    RAISE EXCEPTION 'voice_not_enabled' USING ERRCODE = '55000';
  END IF;
  IF grant_.suspended THEN
    RAISE EXCEPTION 'voice_suspended' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.tenant t WHERE t.id = p_tenant AND t.state = 'active') THEN
    RAISE EXCEPTION 'workspace_not_active' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.voice_provider p WHERE p.code = p_provider AND p.category = 'telephony'
                 AND p.state = 'enabled' AND p.health <> 'down') THEN
    RAISE EXCEPTION 'provider_unavailable' USING ERRCODE = '55000';
  END IF;
  policy := app.voice_policy(p_tenant);
  IF policy IS NULL OR NOT coalesce((policy ->> p_direction)::boolean, false) THEN
    RAISE EXCEPTION 'direction_not_allowed' USING ERRCODE = '55000';
  END IF;
  -- a call of unknown outcome may well be live, so it keeps its place until it is too old to be
  IF (SELECT count(*) FROM app.voice_session s WHERE s.tenant_id = p_tenant AND s.id IS DISTINCT FROM p_self
      AND s.state NOT IN ('completed', 'failed', 'cancelled')
      AND (s.state <> 'unknown' OR s.progressed_at > now() - interval '4 hours')) >= grant_.max_concurrent THEN
    RAISE EXCEPTION 'capacity_allocated' USING ERRCODE = '55000';
  END IF;
  IF p_direction = 'outbound' THEN
    IF p_customer IS NULL THEN
      RAISE EXCEPTION 'customer_required' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM platform.recovery_hold h WHERE h.released_at IS NULL) THEN
      RAISE EXCEPTION 'recovery_hold' USING ERRCODE = '55000';
    END IF;
    IF app.contact_withdrawn(p_customer, 'voice') THEN
      RAISE EXCEPTION 'contact_withdrawn' USING ERRCODE = '55000';
    END IF;
    IF coalesce((SELECT r.restricted FROM app.processing_restriction r WHERE r.tenant_id = p_tenant
                 AND r.customer_id IN (SELECT app.governance_family(p_tenant, p_customer))
                 AND r.processing = 'reply_send' ORDER BY r.seq DESC LIMIT 1), false) THEN
      RAISE EXCEPTION 'processing_restricted' USING ERRCODE = '55000';
    END IF;
    -- the window is read in the workspace's time zone: the customer's own zone is not known yet
    hour := extract(hour FROM now() AT TIME ZONE (policy ->> 'timeZone'))::integer;
    IF hour < (policy -> 'callingHours' ->> 'from')::integer OR hour >= (policy -> 'callingHours' ->> 'to')::integer THEN
      RAISE EXCEPTION 'outside_calling_hours' USING ERRCODE = '55000';
    END IF;
  END IF;
END
$$;

-- One request key, one session. Asking again gives the same answer; asking differently with the same key is refused.
CREATE FUNCTION app.voice_replayed(p_tenant uuid, p_key text, p_sha text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = p_tenant AND x.request_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF s.request_sha256 <> p_sha THEN
    RAISE EXCEPTION 'voice: that request key was used for something else' USING ERRCODE = '23505';
  END IF;
  RETURN s.id;
END
$$;

CREATE FUNCTION app.voice_open_outbound(p_key text, p_provider text, p_customer uuid, p_endpoint text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  -- the number is not in the fingerprint: a hash of a phone number can be reversed by trying numbers, and outlives erasure
  sha    text := encode(sha256(convert_to(concat_ws('|', 'outbound', p_provider, p_customer), 'UTF8')), 'hex');
  made   uuid;
BEGIN
  PERFORM app.require('voice.operate');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  made := app.voice_replayed(tenant, p_key, sha);
  IF made IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = made AND x.endpoint <> p_endpoint) THEN
      RAISE EXCEPTION 'voice: that request key was used for something else' USING ERRCODE = '23505';
    END IF;
    RETURN made;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.customer_entity c WHERE c.tenant_id = tenant AND c.id = p_customer) THEN
    RAISE EXCEPTION 'voice: no such customer' USING ERRCODE = '22023';
  END IF;
  -- the number must be one this customer is already known by: nothing dials a number typed into a request
  IF NOT EXISTS (SELECT 1 FROM app.customer_identifier i WHERE i.tenant_id = tenant AND i.value = p_endpoint
                 AND i.kind = 'phone' AND i.state <> 'unlinked' AND i.customer_id IN (SELECT app.governance_family(tenant, p_customer))) THEN
    RAISE EXCEPTION 'unknown_number' USING ERRCODE = '55000';
  END IF;
  PERFORM app.voice_admit(tenant, 'outbound', p_provider, p_customer);
  INSERT INTO app.voice_session (tenant_id, direction, provider, endpoint, customer_id, assurance, request_key, request_sha256, opened_by)
  VALUES (tenant, 'outbound', p_provider, p_endpoint, p_customer, 'claimed', p_key, sha, app.current_principal())
  RETURNING id INTO made;
  RETURN made;
END
$$;

-- Whose secret a signed event was checked with: the one place that says. p_new: for something that did not exist before.
CREATE FUNCTION app.voice_connection_tenant(p_connection uuid, p_new boolean) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.tenant_id FROM app.inbound_connection c WHERE c.id = p_connection AND c.channel = 'voice' AND c.state = 'active'
$$;
REVOKE ALL ON FUNCTION app.voice_connection_tenant(uuid, boolean) FROM PUBLIC;

-- An incoming call, announced by a verified provider event. The workspace comes from the connection, never from the payload.
CREATE FUNCTION app.voice_open_inbound(p_connection uuid, p_provider text, p_ref text, p_endpoint text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
  sha    text := encode(sha256(convert_to(concat_ws('|', 'inbound', p_connection, p_ref), 'UTF8')), 'hex');
  key    text := 'in:' || encode(sha256(convert_to(p_provider || '|' || p_ref, 'UTF8')), 'hex');
  made   uuid;
BEGIN
  tenant := app.voice_connection_tenant(p_connection, true);
  IF tenant IS NULL THEN
    RAISE EXCEPTION 'voice: no such connection' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  made := app.voice_replayed(tenant, key, sha);
  IF made IS NOT NULL THEN RETURN made; END IF;
  PERFORM app.voice_admit(tenant, 'inbound', p_provider, NULL);
  INSERT INTO app.voice_session (tenant_id, direction, state, provider, provider_ref, endpoint, request_key, request_sha256)
  VALUES (tenant, 'inbound', 'initializing', p_provider, p_ref, p_endpoint, key, sha) -- the number identifies no one
  RETURNING id INTO made;
  RETURN made;
END
$$;

-- A person moves a session, knowing which version they saw.
CREATE FUNCTION app.voice_move(p_session uuid, p_version integer, p_state text, p_reason text, p_ref text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  s app.voice_session;
BEGIN
  PERFORM app.require('voice.operate');
  IF p_state = 'initializing' THEN -- before the row is locked, in the order the opening functions take them
    PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || app.current_tenant()::text, 0));
  END IF;
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = app.current_tenant() AND x.id = p_session FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'voice: no such session' USING ERRCODE = '22023';
  END IF;
  IF s.state_version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'voice: the session has moved on since you looked' USING ERRCODE = '40001';
  END IF;
  -- that a call rang, connected or carried speech is the provider's to say; a person may start, stop and reconcile
  IF NOT coalesce(p_state = 'terminating'
       OR (p_state = 'cancelled' AND s.state IN ('created', 'initializing', 'ringing'))
       OR (p_state = 'failed' AND s.state IN ('created', 'initializing', 'unknown'))
       OR (p_state = 'initializing' AND s.state IN ('created', 'initializing') AND s.direction = 'outbound')
       OR (p_state = 'unknown' AND s.state = 'initializing')
       OR (p_state = 'completed' AND s.state = 'unknown'), false) THEN
    RAISE EXCEPTION 'voice: only the provider can say a % call is %', s.state, p_state USING ERRCODE = '55000';
  END IF;
  -- the claim to dial is admitted again: consent, suspension and hours may have changed since the session was opened
  IF p_state = 'initializing' AND s.state = 'created' THEN
    PERFORM app.voice_admit(s.tenant_id, s.direction, s.provider, s.customer_id, s.id);
  END IF;
  IF s.state = 'unknown' AND length(btrim(coalesce(p_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'voice: say how you know what happened' USING ERRCODE = '22023';
  END IF;
  UPDATE app.voice_session x SET state = p_state,
    end_reason = CASE WHEN p_state IN ('completed', 'failed', 'cancelled')
                      THEN CASE WHEN s.state = 'unknown' THEN 'reconciled' ELSE p_reason END ELSE x.end_reason END,
    reconciliation = CASE WHEN s.state = 'unknown' THEN p_reason ELSE x.reconciliation END,
    provider_ref = coalesce(x.provider_ref, CASE WHEN s.state = 'initializing' THEN p_ref END)
  WHERE x.tenant_id = s.tenant_id AND x.id = s.id
  RETURNING x.state_version INTO s.state_version;
  RETURN s.state_version;
END
$$;

-- A verified provider event. Applied at most once; one that arrives late or makes no sense is kept and changes nothing.
CREATE FUNCTION app.voice_apply_event(p_connection uuid, p_provider text, p_event text, p_ref text, p_type text, p_sequence bigint,
  p_occurred timestamptz, p_sha text, p_client uuid DEFAULT NULL, p_detail text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
  s      app.voice_session;
  next   text;
  done   text := 'stale';
BEGIN
  -- the connection is the one whose secret signed the event: it can speak only of its own workspace's calls
  tenant := app.voice_connection_tenant(p_connection, false);
  IF tenant IS NULL THEN
    RAISE EXCEPTION 'voice: no such connection' USING ERRCODE = '22023';
  END IF;
  -- a workspace being moved or closed takes no writes; the provider delivers again
  IF NOT EXISTS (SELECT 1 FROM platform.tenant t WHERE t.id = tenant AND t.state = 'active') THEN
    RAISE EXCEPTION 'workspace_not_active' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO s FROM app.voice_session x
  WHERE x.tenant_id = tenant AND x.provider = p_provider AND x.provider_ref = p_ref FOR UPDATE;
  IF NOT FOUND THEN
    -- the answer to a dial was lost, or has not arrived yet: the provider echoes the key it was dialled with
    SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_client AND x.provider = p_provider
      AND x.direction = 'outbound' AND x.provider_ref IS NULL AND x.state IN ('initializing', 'unknown') FOR UPDATE;
    IF NOT FOUND THEN RETURN 'unknown_session'; END IF;
    UPDATE app.voice_session x SET provider_ref = p_ref WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
  END IF;
  IF EXISTS (SELECT 1 FROM app.voice_provider_event e WHERE e.tenant_id = s.tenant_id AND e.provider = p_provider
             AND e.event_id = p_event) THEN
    RETURN 'duplicate';
  END IF;
  next := CASE p_type WHEN 'ringing' THEN 'ringing' WHEN 'answered' THEN 'connected' WHEN 'media_started' THEN 'active'
                      WHEN 'media_lost' THEN 'interrupted' WHEN 'media_resumed' THEN 'active'
                      WHEN 'transfer_started' THEN 'transferring' WHEN 'transfer_completed' THEN 'completed'
                      WHEN 'transfer_failed' THEN 'active' WHEN 'ended' THEN 'completed' WHEN 'failed' THEN 'failed' END;
  -- "ended" from a state that cannot complete directly goes by way of terminating
  IF p_type = 'ended' AND s.state IN ('initializing', 'ringing', 'connected', 'active', 'interrupted')
     AND (p_sequence IS NULL OR s.provider_sequence IS NULL OR p_sequence > s.provider_sequence) THEN
    UPDATE app.voice_session x SET state = 'terminating' WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
    s.state := 'terminating';
  END IF;
  IF (p_sequence IS NULL OR s.provider_sequence IS NULL OR p_sequence > s.provider_sequence)
     AND EXISTS (SELECT 1 FROM platform.voice_transition t WHERE t.from_state = s.state AND t.to_state = next) THEN
    UPDATE app.voice_session x SET state = next, provider_sequence = coalesce(p_sequence, x.provider_sequence),
      end_reason = CASE WHEN next IN ('completed', 'failed') THEN 'provider_' || coalesce(p_detail, p_type) ELSE x.end_reason END
    WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
    done := 'applied';
  END IF;
  INSERT INTO app.voice_provider_event (tenant_id, provider, event_id, session_id, type, sequence, occurred_at, body_sha256, result)
  VALUES (s.tenant_id, p_provider, p_event, s.id, p_type, p_sequence, p_occurred, p_sha, done);
  RETURN done;
END
$$;

-- Silence is not failure: a session that has said nothing for too long becomes unknown, to be reconciled.
CREATE FUNCTION app.voice_sweep(p_quiet_minutes integer DEFAULT 240) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE moved integer;
BEGIN
  UPDATE app.voice_session s SET state = 'unknown'
  WHERE s.state IN ('initializing', 'ringing', 'connected', 'active', 'interrupted', 'transferring', 'terminating')
    AND s.progressed_at < now() - make_interval(mins => greatest(p_quiet_minutes, 5));
  GET DIAGNOSTICS moved = ROW_COUNT;
  -- never dialled, never will be
  UPDATE app.voice_session s SET state = 'cancelled', end_reason = 'not_started'
  WHERE s.state = 'created' AND s.progressed_at < now() - make_interval(mins => greatest(p_quiet_minutes, 5));
  -- the number goes once the record has served; a legal hold keeps it
  UPDATE app.voice_session s SET endpoint = NULL
  WHERE s.endpoint IS NOT NULL AND (s.ended_at IS NOT NULL OR s.state = 'unknown') -- never reconciled is still kept no longer
    AND coalesce(s.ended_at, s.progressed_at) < now() - make_interval(days =>
          coalesce((app.voice_policy(s.tenant_id) ->> 'retentionDays')::integer, 90))
    AND NOT app.governance_customer_held(s.tenant_id, s.customer_id);
  RETURN moved;
END
$$;

CREATE FUNCTION app.voice_record_turn(p_session uuid, p_speaker text, p_language text, p_provider text, p_model text, p_agent text,
  p_interrupted boolean) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  s      app.voice_session;
  n      integer;
BEGIN
  PERFORM app.require('voice.operate');
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'voice: no such session' USING ERRCODE = '22023';
  END IF;
  IF s.state NOT IN ('connected', 'active', 'interrupted') THEN
    RAISE EXCEPTION 'voice: no one is speaking on a session that is %', s.state USING ERRCODE = '55000';
  END IF;
  IF p_speaker = 'agent' AND s.customer_id IS NOT NULL AND coalesce((SELECT r.restricted FROM app.processing_restriction r
       WHERE r.tenant_id = tenant AND r.customer_id IN (SELECT app.governance_family(tenant, s.customer_id))
       AND r.processing = 'ai_processing' ORDER BY r.seq DESC LIMIT 1), false) THEN
    RAISE EXCEPTION 'processing_restricted' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce(max(t.seq), 0) + 1 INTO n FROM app.voice_turn t WHERE t.tenant_id = tenant AND t.session_id = p_session;
  INSERT INTO app.voice_turn (tenant_id, session_id, seq, speaker, language, provider, model_version, agent, interrupted)
  VALUES (tenant, p_session, n, p_speaker, p_language, p_provider, p_model, p_agent, coalesce(p_interrupted, false));
  -- a call someone is speaking on is not a silent one
  UPDATE app.voice_session x SET progressed_at = now() WHERE x.tenant_id = tenant AND x.id = p_session;
  RETURN n;
END
$$;

-- Whether a language may be offered at all: heard, spoken, conversed in and screened for safety, each qualified.
CREATE FUNCTION app.voice_offerable_languages() RETURNS TABLE (language text, locale text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH latest AS (
    SELECT DISTINCT ON (l.language, l.locale, l.provider, l.model_version, l.facet) l.* FROM platform.voice_language l
    ORDER BY l.language, l.locale, l.provider, l.model_version, l.facet, l.seq DESC)
  -- all four from one model: measurements of different models do not add up to a working one
  SELECT DISTINCT q.language, q.locale FROM (
    SELECT l.language, l.locale FROM latest l
    JOIN platform.voice_provider p ON p.code = l.provider AND p.state = 'enabled' AND p.health <> 'down'
    WHERE l.status = 'qualified' AND l.facet IN ('speech_to_text', 'text_to_speech', 'conversation', 'safety')
    GROUP BY l.language, l.locale, l.provider, l.model_version HAVING count(DISTINCT l.facet) = 4) q
  ORDER BY 1, 2
$$;

CREATE FUNCTION app.voice_record_language(p_session uuid, p_language text, p_outcome text, p_source text, p_evidence jsonb,
  p_reason text, p_overrides integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  n      integer;
BEGIN
  PERFORM app.require('voice.operate');
  PERFORM 1 FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'voice: no such session' USING ERRCODE = '22023';
  END IF;
  -- a language cannot be recorded as selected unless it is qualified, whoever asks
  IF p_outcome = 'selected' AND NOT EXISTS (SELECT 1 FROM app.voice_offerable_languages() o WHERE o.language = p_language) THEN
    RAISE EXCEPTION 'voice: that language is not qualified' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce(max(d.seq), 0) + 1 INTO n FROM app.voice_language_decision d WHERE d.tenant_id = tenant AND d.session_id = p_session;
  INSERT INTO app.voice_language_decision (tenant_id, session_id, seq, language, outcome, source, evidence, reason, overrides)
  VALUES (tenant, p_session, n, p_language, p_outcome, p_source, p_evidence, p_reason, p_overrides);
  RETURN n;
END
$$;

CREATE FUNCTION app.voice_handover_step(p_session uuid, p_step text, p_reason text, p_queue text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  h      app.voice_handover;
BEGIN
  PERFORM app.require('voice.operate');
  PERFORM 1 FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session
    AND x.state NOT IN ('completed', 'failed', 'cancelled') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'voice: no such open session' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO h FROM app.voice_handover x WHERE x.tenant_id = tenant AND x.session_id = p_session
    AND x.state IN ('requested', 'accepted');
  IF p_step = 'request' THEN
    IF h.id IS NOT NULL THEN RETURN h.id; END IF;
    INSERT INTO app.voice_handover (tenant_id, session_id, reason, queue, requested_by)
    VALUES (tenant, p_session, p_reason, p_queue, app.current_principal()) RETURNING * INTO h;
  ELSIF h.id IS NULL THEN
    RAISE EXCEPTION 'voice: no handover was asked for' USING ERRCODE = '55000';
  ELSIF p_step = 'accept' AND h.state = 'requested' THEN
    UPDATE app.voice_handover x SET state = 'accepted', accepted_by = app.current_principal(), accepted_at = now()
    WHERE x.tenant_id = tenant AND x.id = h.id;
  ELSIF p_step = 'complete' AND h.state = 'accepted' AND h.accepted_by = app.current_principal() THEN
    UPDATE app.voice_handover x SET state = 'completed', outcome = p_reason, ended_at = now() WHERE x.tenant_id = tenant AND x.id = h.id;
  ELSIF p_step = 'fail' THEN
    UPDATE app.voice_handover x SET state = 'failed', outcome = p_reason, ended_at = now() WHERE x.tenant_id = tenant AND x.id = h.id;
  ELSE
    RAISE EXCEPTION 'voice: a handover that is % cannot %', h.state, p_step USING ERRCODE = '55000';
  END IF;
  RETURN h.id;
END
$$;

-- Records that an operation came out of a call, in the same transaction that requested it. What may follow from an
-- unverified caller is limited here: money and account changes are refused, because nothing can verify a caller yet.
CREATE FUNCTION app.voice_link_operation(p_session uuid, p_operation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  s      app.voice_session;
  o      app.operation;
BEGIN
  PERFORM app.require('voice.operate');
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session;
  SELECT * INTO o FROM app.operation x WHERE x.tenant_id = tenant AND x.id = p_operation;
  IF s.id IS NULL OR o.id IS NULL THEN
    RAISE EXCEPTION 'voice: no such session or operation' USING ERRCODE = '22023';
  END IF;
  IF o.operation IN ('refund.request', 'account.change_request') THEN
    RAISE EXCEPTION 'caller_not_verified' USING ERRCODE = '42501';
  END IF;
  INSERT INTO app.voice_operation (tenant_id, session_id, operation_id, linked_by)
  VALUES (tenant, p_session, p_operation, app.current_principal()) ON CONFLICT DO NOTHING;
END
$$;

CREATE FUNCTION app.voice_campaign_save(p_name text, p_purpose text, p_id uuid DEFAULT NULL, p_status text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE made uuid := p_id;
BEGIN
  PERFORM app.require('voice.operate');
  IF p_id IS NULL THEN
    INSERT INTO app.voice_campaign (tenant_id, name, purpose, created_by)
    VALUES (app.current_tenant(), p_name, p_purpose, app.current_principal()) RETURNING id INTO made;
  ELSE
    UPDATE app.voice_campaign c SET status = p_status WHERE c.tenant_id = app.current_tenant() AND c.id = p_id AND c.status <> 'closed';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'voice: no such open campaign' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN made;
END
$$;

-- a person erased from the record is erased from the calls too
CREATE FUNCTION app.voice_forget_customer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE app.voice_session s SET endpoint = NULL, reconciliation = NULL
  WHERE s.tenant_id = NEW.tenant_id AND (s.customer_id IN (SELECT app.governance_family(NEW.tenant_id, NEW.customer_id))
    -- an incoming call names no customer, but it carries their number
    OR s.endpoint IN (SELECT i.value FROM app.customer_identifier i WHERE i.tenant_id = NEW.tenant_id AND i.kind = 'phone'
                      AND i.customer_id IN (SELECT app.governance_family(NEW.tenant_id, NEW.customer_id))));
  RETURN NULL;
END
$$;
-- named to fire before erase_apply, while the customer's numbers and merged records can still be read
CREATE TRIGGER a_voice_forget AFTER INSERT ON app.customer_erasure FOR EACH ROW EXECUTE FUNCTION app.voice_forget_customer();

-- ---- operator ------------------------------------------------------------------------------------------------------------
CREATE FUNCTION platform.voice_enable(p_operator uuid, p_tenant uuid, p_enabled boolean, p_max integer, p_suspended boolean,
  p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.voice_tenant (tenant_id, enabled, max_concurrent, suspended, changed_by, reason)
  VALUES (p_tenant, p_enabled, p_max, p_suspended, p_operator, p_reason)
  ON CONFLICT (tenant_id) DO UPDATE SET enabled = excluded.enabled, max_concurrent = excluded.max_concurrent,
    suspended = excluded.suspended, changed_by = excluded.changed_by, reason = excluded.reason, at = now();
END
$$;

CREATE FUNCTION platform.voice_set_provider(p_operator uuid, p_code text, p_category text, p_adapter text, p_capabilities jsonb,
  p_regions text[], p_state text, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.voice_provider (code, category, adapter, capabilities, regions, state, changed_by, reason)
  VALUES (p_code, p_category, p_adapter, p_capabilities, p_regions, p_state, p_operator, p_reason)
  ON CONFLICT (code) DO UPDATE SET adapter = excluded.adapter, capabilities = excluded.capabilities, regions = excluded.regions,
    state = excluded.state, changed_by = excluded.changed_by, reason = excluded.reason, changed_at = now();
END
$$;

CREATE FUNCTION platform.voice_qualify(p_operator uuid, p_language text, p_locale text, p_provider text, p_model text, p_facet text,
  p_status text, p_evidence text, p_limitations text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.voice_language (language, locale, provider, model_version, facet, status, evidence, limitations, decided_by)
  VALUES (p_language, p_locale, p_provider, p_model, p_facet, p_status, p_evidence, p_limitations, p_operator);
END
$$;

CREATE FUNCTION platform.voice_set_health(p_provider text, p_health text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE platform.voice_provider SET health = p_health, health_at = now() WHERE code = p_provider
$$;

REVOKE ALL ON platform.voice_provider, platform.voice_language, platform.voice_tenant, platform.voice_transition FROM PUBLIC;
GRANT SELECT ON platform.voice_transition TO mr_app;
GRANT SELECT ON platform.voice_provider, platform.voice_language, platform.voice_tenant, platform.voice_transition
  TO mr_platform, mr_maintenance;
GRANT SELECT (code, category, capabilities, regions, state, health) ON platform.voice_provider TO mr_app;

REVOKE ALL ON FUNCTION app.voice_policy(uuid), app.voice_admit(uuid, text, text, uuid, uuid), app.voice_replayed(uuid, text, text),
  app.voice_open_outbound(text, text, uuid, text), app.voice_open_inbound(uuid, text, text, text),
  app.voice_move(uuid, integer, text, text, text),
  app.voice_apply_event(uuid, text, text, text, text, bigint, timestamptz, text, uuid, text),
  app.voice_sweep(integer), app.voice_record_turn(uuid, text, text, text, text, text, boolean), app.voice_offerable_languages(),
  app.voice_record_language(uuid, text, text, text, jsonb, text, integer), app.voice_handover_step(uuid, text, text, text),
  app.voice_link_operation(uuid, uuid), app.voice_campaign_save(text, text, uuid, text),
  platform.voice_enable(uuid, uuid, boolean, integer, boolean, text),
  platform.voice_set_provider(uuid, text, text, text, jsonb, text[], text, text),
  platform.voice_qualify(uuid, text, text, text, text, text, text, text, text), platform.voice_set_health(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_open_outbound(text, text, uuid, text), app.voice_move(uuid, integer, text, text, text),
  app.voice_record_turn(uuid, text, text, text, text, text, boolean), app.voice_offerable_languages(),
  app.voice_record_language(uuid, text, text, text, jsonb, text, integer), app.voice_handover_step(uuid, text, text, text),
  app.voice_link_operation(uuid, uuid), app.voice_campaign_save(text, text, uuid, text) TO mr_app;
GRANT EXECUTE ON FUNCTION app.voice_open_inbound(uuid, text, text, text),
  app.voice_apply_event(uuid, text, text, text, text, bigint, timestamptz, text, uuid, text) TO mr_ingress;
GRANT EXECUTE ON FUNCTION app.voice_sweep(integer) TO mr_maintenance;
GRANT EXECUTE ON FUNCTION platform.voice_enable(uuid, uuid, boolean, integer, boolean, text),
  platform.voice_set_provider(uuid, text, text, text, jsonb, text[], text, text),
  platform.voice_qualify(uuid, text, text, text, text, text, text, text, text) TO mr_platform;
GRANT EXECUTE ON FUNCTION platform.voice_set_health(text, text) TO mr_maintenance, mr_platform;

-- the announcer runs as the application with a workspace token and no person
CREATE FUNCTION app.voice_unannounced(p_limit integer DEFAULT 100)
RETURNS TABLE (id uuid, version integer, direction text, state text, correlation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
BEGIN
  -- marking without publishing loses an event, so a person who calls this must be one who could change the calls anyway
  IF app.current_principal() IS NOT NULL THEN
    PERFORM app.require('voice.operate');
  END IF;
  RETURN QUERY
  UPDATE app.voice_session s SET announced = s.state_version
  WHERE s.tenant_id = app.current_tenant() AND s.id IN (SELECT x.id FROM app.voice_session x
        WHERE x.tenant_id = app.current_tenant() AND x.announced < x.state_version LIMIT p_limit FOR UPDATE SKIP LOCKED)
  RETURNING s.id, s.state_version, s.direction, s.state, s.correlation_id;
END
$$;
REVOKE ALL ON FUNCTION app.voice_unannounced(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_unannounced(integer) TO mr_app;

-- ---- evidence ------------------------------------------------------------------------------------------------------------
INSERT INTO ledger.class VALUES ('voice', 'confidential');
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('voice.opened', 'voice', 'system_record', '{id}', NULL, NULL, 'created_at',
    '{id,direction,state,provider,customer_id,assurance,recording,opened_by,correlation_id}', '{}'),
  ('voice.state', 'voice', 'system_record', '{id,state_version}', NULL, NULL, NULL,
    '{id,state,state_version,end_reason,correlation_id}', '{reconciliation}'),
  ('voice.language', 'voice', 'system_record', '{session_id,seq}', NULL, NULL, 'at',
    '{session_id,language,outcome,source,reason,overrides}', '{}'),
  ('voice.handover', 'voice', 'human_assertion', '{id,state}', NULL, NULL, NULL,
    '{session_id,state,reason,requested_by,accepted_by,outcome}', '{}'),
  ('voice.operation', 'voice', 'system_record', '{session_id,operation_id}', 'operation_id', NULL, 'at',
    '{session_id,operation_id,linked_by}', '{}');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.voice_session FOR EACH ROW EXECUTE FUNCTION ledger.capture('voice.opened');
CREATE TRIGGER zz_evidence_state AFTER UPDATE OF state ON app.voice_session FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION ledger.capture('voice.state');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.voice_language_decision FOR EACH ROW EXECUTE FUNCTION ledger.capture('voice.language');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE OF state ON app.voice_handover FOR EACH ROW
  EXECUTE FUNCTION ledger.capture('voice.handover');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.voice_operation FOR EACH ROW EXECUTE FUNCTION ledger.capture('voice.operation');
UPDATE ledger.producer p SET source = x.tbl::regclass FROM (VALUES
  ('voice.opened', 'app.voice_session'), ('voice.state', 'app.voice_session'), ('voice.language', 'app.voice_language_decision'),
  ('voice.handover', 'app.voice_handover'), ('voice.operation', 'app.voice_operation')) AS x (code, tbl)
WHERE p.code = x.code;

COMMIT;
