-- migration: 003_telephony
-- domain: voice
-- purpose: MR-VCE Phase 3. Real telephone calls through a carrier: webhook context, inbound routing and rejection,
--   outbound requests with consent, destination and frequency limits, dialling by the platform, ending, and reconciliation.
--   A call is a voice session; this adds what a carrier needs to it. No audio, recording or transcript.
-- compatibility: expand
-- recovery: forward-only: suspend the provider with platform.voice_set_provider, or a workspace with platform.voice_enable
-- tenant-impact: high
-- security-review: not yet reviewed. Adds functions callable by mr_ingress from the public internet.
-- index-lock-ack: indexes are on tables created here or on app.voice_session, which is new in this release
-- Requires voice 001 and 002, governance 001. Applied as a superuser. One transaction.

BEGIN;

ALTER TABLE app.voice_session
  ADD COLUMN config_id     uuid,
  ADD COLUMN source_number text CHECK (source_number ~ '^\+[1-9][0-9]{6,14}$'),
  ADD COLUMN purpose       text CHECK (purpose ~ '^[a-z0-9_.-]{2,60}$'),
  ADD COLUMN route         jsonb CHECK (octet_length(route::text) <= 4096),
  ADD COLUMN end_requested boolean NOT NULL DEFAULT false,
  ADD COLUMN hung_up_at    timestamptz,
  ADD COLUMN checked_at    timestamptz,
  ADD FOREIGN KEY (tenant_id, config_id) REFERENCES app.voice_provider_config (tenant_id, id);
CREATE INDEX voice_session_to_dial ON app.voice_session (tenant_id, created_at) WHERE state = 'created';
GRANT SELECT (created_at, progressed_at, end_requested, hung_up_at, checked_at, config_id) ON app.voice_session TO mr_maintenance;

-- how many calls a day a workspace may place at all, whatever its settings say: the bound on a stolen account
ALTER TABLE platform.voice_tenant ADD COLUMN daily_outbound_limit integer NOT NULL DEFAULT 200
  CHECK (daily_outbound_limit BETWEEN 0 AND 1000000);

-- Where the platform may telephone, and when: by the called country's own clock, six hours a day at most. Nothing is
-- dialled to a country until an operator records a lawyer's clearance. Register: docs/voice/legal/04-country-register.md.
CREATE TABLE platform.voice_destination (
  prefix     text       PRIMARY KEY CHECK (prefix ~ '^\+2[0-9]{1,2}$'),
  country    text       NOT NULL UNIQUE CHECK (country ~ '^[A-Z]{2}$'),
  zones      text[]     NOT NULL CHECK (cardinality(zones) > 0),        -- a call must be inside the window in every one
  weekdays   integer[]  NOT NULL CHECK (weekdays <@ ARRAY[1,2,3,4,5,6,7]), -- ISO: 1 is Monday
  open_hour  integer    NOT NULL DEFAULT 10 CHECK (open_hour BETWEEN 0 AND 23),
  close_hour integer    NOT NULL DEFAULT 16 CHECK (close_hour BETWEEN 1 AND 24),
  holidays   date[]     NOT NULL DEFAULT '{}',
  cleared    boolean    NOT NULL DEFAULT false,
  reference  text       CHECK (length(reference) <= 300), -- which review cleared it
  changed_by uuid,
  changed_at timestamptz,
  CHECK (close_hour > open_hour AND close_hour - open_hour <= 6),
  CHECK (NOT cleared OR length(btrim(coalesce(reference, ''))) >= 10)
);
INSERT INTO platform.voice_destination (prefix, country, zones, weekdays)
SELECT x.prefix, x.country, string_to_array(x.zones, ','),
       CASE WHEN x.country IN ('DZ', 'DJ', 'EG', 'LY', 'SD', 'SO') THEN ARRAY[7,1,2,3,4] ELSE ARRAY[1,2,3,4,5] END
FROM (VALUES
  ('+213','DZ','Africa/Algiers'), ('+244','AO','Africa/Luanda'), ('+229','BJ','Africa/Porto-Novo'),
  ('+267','BW','Africa/Gaborone'), ('+226','BF','Africa/Ouagadougou'), ('+257','BI','Africa/Bujumbura'),
  ('+238','CV','Atlantic/Cape_Verde'), ('+237','CM','Africa/Douala'), ('+236','CF','Africa/Bangui'),
  ('+235','TD','Africa/Ndjamena'), ('+269','KM','Indian/Comoro'), ('+242','CG','Africa/Brazzaville'),
  ('+243','CD','Africa/Kinshasa,Africa/Lubumbashi'), ('+225','CI','Africa/Abidjan'), ('+253','DJ','Africa/Djibouti'),
  ('+20','EG','Africa/Cairo'), ('+240','GQ','Africa/Malabo'), ('+291','ER','Africa/Asmara'), ('+268','SZ','Africa/Mbabane'),
  ('+251','ET','Africa/Addis_Ababa'), ('+241','GA','Africa/Libreville'), ('+220','GM','Africa/Banjul'),
  ('+233','GH','Africa/Accra'), ('+224','GN','Africa/Conakry'), ('+245','GW','Africa/Bissau'), ('+254','KE','Africa/Nairobi'),
  ('+266','LS','Africa/Maseru'), ('+231','LR','Africa/Monrovia'), ('+218','LY','Africa/Tripoli'),
  ('+261','MG','Indian/Antananarivo'), ('+265','MW','Africa/Blantyre'), ('+223','ML','Africa/Bamako'),
  ('+222','MR','Africa/Nouakchott'), ('+230','MU','Indian/Mauritius'), ('+212','MA','Africa/Casablanca'),
  ('+258','MZ','Africa/Maputo'), ('+264','NA','Africa/Windhoek'), ('+227','NE','Africa/Niamey'), ('+234','NG','Africa/Lagos'),
  ('+250','RW','Africa/Kigali'), ('+239','ST','Africa/Sao_Tome'), ('+221','SN','Africa/Dakar'), ('+248','SC','Indian/Mahe'),
  ('+232','SL','Africa/Freetown'), ('+252','SO','Africa/Mogadishu'), ('+27','ZA','Africa/Johannesburg'),
  ('+211','SS','Africa/Juba'), ('+249','SD','Africa/Khartoum'), ('+255','TZ','Africa/Dar_es_Salaam'), ('+228','TG','Africa/Lome'),
  ('+216','TN','Africa/Tunis'), ('+256','UG','Africa/Kampala'), ('+260','ZM','Africa/Lusaka'), ('+263','ZW','Africa/Harare')
) AS x (prefix, country, zones);
REVOKE ALL ON platform.voice_destination FROM PUBLIC;
GRANT SELECT ON platform.voice_destination TO mr_platform;

CREATE FUNCTION platform.voice_set_destination(p_operator uuid, p_country text, p_open integer, p_close integer,
  p_weekdays integer[], p_holidays date[], p_cleared boolean, p_reference text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  UPDATE platform.voice_destination SET open_hour = p_open, close_hour = p_close, weekdays = p_weekdays, holidays = p_holidays,
    cleared = p_cleared, reference = p_reference, changed_by = p_operator, changed_at = now()
  WHERE country = p_country;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such country' USING ERRCODE = '22023'; END IF;
END
$$;
REVOKE ALL ON FUNCTION platform.voice_set_destination(uuid, text, integer, integer, integer[], date[], boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.voice_set_destination(uuid, text, integer, integer, integer[], date[], boolean, text) TO mr_platform;

ALTER TABLE app.voice_resource ADD CHECK (type <> 'telephone_number' OR external_ref IS NULL OR external_ref ~ '^\+[1-9][0-9]{6,14}$');

SET ROLE mr_owner;

-- which audio stream belonged to which call: what Phase 4 attaches to
CREATE TABLE app.voice_media (
  tenant_id  uuid        NOT NULL,
  session_id uuid        NOT NULL,
  stream_ref text        NOT NULL CHECK (stream_ref ~ '^[A-Za-z0-9._:-]{4,128}$'),
  format     text        NOT NULL CHECK (length(format) <= 60),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  PRIMARY KEY (tenant_id, session_id, stream_ref),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.voice_session (tenant_id, id)
);

-- incoming calls turned away, and why. No number.
CREATE TABLE app.voice_rejection (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  provider     text        NOT NULL,
  provider_ref text        NOT NULL CHECK (provider_ref ~ '^[A-Za-z0-9._:-]{4,128}$'),
  reason       text        NOT NULL CHECK (reason ~ '^[a-z_]{2,60}$'),
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, provider, provider_ref)
);

RESET ROLE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_media', 'voice_rejection'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format($p$CREATE POLICY readable ON app.%I FOR SELECT TO mr_app
      USING (tenant_id = app.current_tenant() AND app.decide('voice.read') IN ('ALLOW', 'REQUIRE_STEP_UP'))$p$, t);
    EXECUTE format('GRANT SELECT ON app.%I TO mr_app', t);
  END LOOP;
END
$$;

-- a provider configuration signs with its own secret, so it is a connection too
CREATE OR REPLACE FUNCTION app.voice_connection_tenant(p_connection uuid, p_new boolean) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.tenant_id FROM app.inbound_connection c WHERE c.id = p_connection AND c.channel = 'voice' AND c.state = 'active'
  UNION ALL
  -- a suspended configuration opens nothing new, but its calls must still be able to end
  SELECT c.tenant_id FROM app.voice_provider_config c WHERE c.id = p_connection
    AND (c.state = 'active' OR (NOT p_new AND c.state = 'suspended'))
$$;

-- ---- what may be dialled -------------------------------------------------------------------------------------------------
-- On top of admission: why this customer may be telephoned at this number for this purpose now. Raises with the reason.
CREATE FUNCTION app.voice_outbound_allowed(p_tenant uuid, p_customer uuid, p_endpoint text, p_purpose text, p_self uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  policy jsonb := app.voice_policy(p_tenant);
  d      platform.voice_destination;
  zone   text;
  there  timestamp;
BEGIN
  IF p_purpose IS NULL THEN RAISE EXCEPTION 'purpose_required' USING ERRCODE = '55000'; END IF;
  IF NOT coalesce((SELECT c.status = 'given' AND coalesce(c.expires_on >= current_date, true) FROM app.consent_record c
       WHERE c.tenant_id = p_tenant AND c.purpose = p_purpose AND c.customer_id IN (SELECT app.governance_family(p_tenant, p_customer))
       ORDER BY c.seq DESC LIMIT 1), false) THEN
    RAISE EXCEPTION 'consent_missing' USING ERRCODE = '55000';
  END IF;
  -- nowhere is dialled that the workspace has not named: none named, none dialled
  IF p_endpoint IS NULL OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(policy -> 'allowedPrefixes', '[]')) a
       WHERE starts_with(p_endpoint, a)) THEN
    RAISE EXCEPTION 'destination_not_allowed' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO d FROM platform.voice_destination x WHERE starts_with(p_endpoint, x.prefix) ORDER BY length(x.prefix) DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'destination_not_covered' USING ERRCODE = '55000'; END IF;
  IF NOT d.cleared THEN RAISE EXCEPTION 'destination_not_cleared' USING ERRCODE = '55000'; END IF;
  FOREACH zone IN ARRAY d.zones LOOP
    there := now() AT TIME ZONE zone;
    IF NOT (extract(isodow FROM there)::integer = ANY (d.weekdays)) OR there::date = ANY (d.holidays)
       OR extract(hour FROM there) < d.open_hour OR extract(hour FROM there) >= d.close_hour THEN
      RAISE EXCEPTION 'outside_calling_hours' USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM app.voice_session s WHERE s.tenant_id = p_tenant AND s.direction = 'outbound' AND s.state <> 'cancelled'
      AND s.id IS DISTINCT FROM p_self AND s.created_at > now() - interval '24 hours'
      AND s.customer_id IN (SELECT app.governance_family(p_tenant, p_customer)))
     >= coalesce((policy ->> 'maxAttemptsPerDay')::integer, 3) THEN
    RAISE EXCEPTION 'contact_frequency' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.voice_session s WHERE s.tenant_id = p_tenant AND s.direction = 'outbound' AND s.state <> 'cancelled'
      AND s.id IS DISTINCT FROM p_self AND s.created_at > now() - interval '24 hours')
     >= coalesce((SELECT g.daily_outbound_limit FROM platform.voice_tenant g WHERE g.tenant_id = p_tenant), 0) THEN
    RAISE EXCEPTION 'daily_limit' USING ERRCODE = '55000';
  END IF;
END
$$;

-- A person asks for a call. The platform picks the configuration and the number it comes from; the worker dials.
CREATE FUNCTION app.voice_request_call(p_key text, p_customer uuid, p_endpoint text, p_purpose text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant     uuid := app.current_tenant();
  candidates jsonb;
  chosen     record;
  made       uuid;
BEGIN
  PERFORM app.require('voice.operate');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT x.id INTO made FROM app.voice_session x WHERE x.tenant_id = tenant AND x.request_key = p_key;
  IF made IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = made
               AND (x.customer_id IS DISTINCT FROM p_customer OR x.purpose IS DISTINCT FROM p_purpose OR x.endpoint <> p_endpoint)) THEN
      RAISE EXCEPTION 'voice: that request key was used for something else' USING ERRCODE = '23505';
    END IF;
    RETURN made;
  END IF;
  SELECT jsonb_agg(jsonb_build_object('config', c.id, 'provider', c.provider, 'health', p.health,
           'usable', p.state = 'enabled' AND p.health <> 'down') ORDER BY c.provider)
    INTO candidates FROM app.voice_provider_config c JOIN platform.voice_provider p ON p.code = c.provider
    WHERE c.tenant_id = tenant AND c.state = 'active' AND p.category = 'telephony';
  -- healthiest first, then the longest-held number: the same facts give the same choice
  SELECT c.id AS config, c.provider, r.external_ref AS number INTO chosen
  FROM app.voice_provider_config c
  JOIN platform.voice_provider p ON p.code = c.provider AND p.category = 'telephony' AND p.state = 'enabled' AND p.health <> 'down'
  JOIN app.voice_resource r ON r.tenant_id = c.tenant_id AND r.provider = c.provider AND r.state = 'active' AND r.type = 'telephone_number'
  WHERE c.tenant_id = tenant AND c.state = 'active'
  ORDER BY array_position(ARRAY['healthy', 'unknown', 'degraded'], p.health), r.created_at, r.id LIMIT 1;
  IF chosen.config IS NULL THEN RAISE EXCEPTION 'no_route' USING ERRCODE = '55000'; END IF;
  PERFORM app.voice_outbound_allowed(tenant, p_customer, p_endpoint, p_purpose, NULL);
  made := app.voice_open_outbound(p_key, chosen.provider, p_customer, p_endpoint);
  UPDATE app.voice_session x SET config_id = chosen.config, source_number = chosen.number, purpose = p_purpose,
    route = jsonb_build_object('candidates', coalesce(candidates, '[]'), 'chosen', chosen.config, 'at', now())
  WHERE x.tenant_id = tenant AND x.id = made;
  RETURN made;
END
$$;

-- The platform takes the next call to dial, checking everything again at the moment of dialling.
CREATE FUNCTION app.voice_claim_dial()
RETURNS TABLE (id uuid, endpoint text, source_number text, provider text, config_id uuid, credential_ref text,
  correlation_id uuid, forward_to text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  tenant uuid := app.voice_system();
  s      app.voice_session;
  why    text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  LOOP
    SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.state = 'created' AND x.direction = 'outbound'
      AND x.config_id IS NOT NULL ORDER BY x.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN; END IF;
    why := NULL;
    BEGIN
      IF s.created_at < now() - interval '5 minutes' THEN
        why := 'expired'; -- a call asked for long ago is not what anyone is expecting now
      ELSE
        PERFORM app.voice_admit(tenant, 'outbound', s.provider, s.customer_id, s.id);
        PERFORM app.voice_outbound_allowed(tenant, s.customer_id, s.endpoint, s.purpose, s.id);
        IF app.voice_connection_tenant(s.config_id, true) IS NULL THEN why := 'provider_not_configured'; END IF;
        IF why IS NULL THEN
          UPDATE app.voice_session x SET state = 'initializing' WHERE x.tenant_id = tenant AND x.id = s.id;
        END IF;
      END IF;
    EXCEPTION WHEN object_not_in_prerequisite_state OR invalid_parameter_value THEN
      why := CASE WHEN SQLERRM ~ '^[a-z_]{2,40}$' THEN SQLERRM ELSE 'refused' END;
    END;
    IF why IS NULL THEN
      RETURN QUERY SELECT s.id, s.endpoint, s.source_number, s.provider, s.config_id, c.credential_ref, s.correlation_id,
        app.voice_policy(tenant) ->> 'forwardTo'
        FROM app.voice_provider_config c WHERE c.tenant_id = tenant AND c.id = s.config_id;
      RETURN;
    END IF;
    UPDATE app.voice_session x SET state = 'cancelled', end_reason = why WHERE x.tenant_id = tenant AND x.id = s.id;
  END LOOP;
END
$$;

CREATE FUNCTION app.voice_dial_result(p_session uuid, p_result text, p_ref text, p_reason text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.voice_system();
  s      app.voice_session;
BEGIN
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such session' USING ERRCODE = '22023'; END IF;
  IF p_ref IS NOT NULL AND s.provider_ref IS NULL THEN
    UPDATE app.voice_session x SET provider_ref = p_ref WHERE x.tenant_id = tenant AND x.id = s.id;
  END IF;
  -- what the provider has since reported stands; a call given up on meanwhile is to be hung up
  IF s.state <> 'initializing' THEN
    IF s.state IN ('completed', 'failed', 'cancelled') AND p_ref IS NOT NULL THEN
      UPDATE app.voice_session x SET end_requested = true WHERE x.tenant_id = tenant AND x.id = s.id;
    END IF;
    RETURN s.state;
  END IF;
  IF p_result = 'failed' THEN
    UPDATE app.voice_session x SET state = 'failed', end_reason = p_reason WHERE x.tenant_id = tenant AND x.id = s.id;
  ELSIF p_result = 'unknown' THEN
    UPDATE app.voice_session x SET state = 'unknown' WHERE x.tenant_id = tenant AND x.id = s.id;
  END IF;
  RETURN p_result;
END
$$;

-- ---- ending --------------------------------------------------------------------------------------------------------------
-- Asking twice is asking once. The provider's report, not this request, says that it ended.
CREATE FUNCTION app.voice_end_call(p_session uuid, p_reason text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE s app.voice_session;
BEGIN
  PERFORM app.require('voice.operate');
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = app.current_tenant() AND x.id = p_session FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such session' USING ERRCODE = '22023'; END IF;
  IF p_reason !~ '^[a-z_]{2,40}$' THEN RAISE EXCEPTION 'voice: say why' USING ERRCODE = '22023'; END IF;
  IF s.state IN ('completed', 'failed', 'cancelled') THEN RETURN s.state; END IF;
  IF s.state = 'created' THEN
    UPDATE app.voice_session x SET state = 'cancelled', end_reason = p_reason WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
    RETURN 'cancelled';
  END IF;
  UPDATE app.voice_session x SET end_requested = true,
    state = CASE WHEN x.state IN ('initializing', 'ringing', 'connected', 'active', 'interrupted', 'transferring')
                 THEN 'terminating' ELSE x.state END
  WHERE x.tenant_id = s.tenant_id AND x.id = s.id;
  RETURN 'terminating';
END
$$;

-- calls to hang up: those asked to end, and any still open in a workspace that has since been suspended
CREATE FUNCTION app.voice_calls_to_end()
RETURNS TABLE (id uuid, provider text, provider_ref text, credential_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE tenant uuid := app.voice_system();
BEGIN
  RETURN QUERY SELECT s.id, s.provider, s.provider_ref, c.credential_ref
    FROM app.voice_session s JOIN app.voice_provider_config c ON c.tenant_id = s.tenant_id AND c.id = s.config_id
    WHERE s.tenant_id = tenant AND s.provider_ref IS NOT NULL AND s.hung_up_at IS NULL AND (s.end_requested
      OR (s.state NOT IN ('completed', 'failed', 'cancelled') AND (
           EXISTS (SELECT 1 FROM platform.voice_tenant g WHERE g.tenant_id = tenant AND (g.suspended OR NOT g.enabled))
           OR EXISTS (SELECT 1 FROM app.voice_environment e WHERE e.tenant_id = tenant AND e.state IN ('suspended', 'deprovisioning')))))
    LIMIT 50;
END
$$;

CREATE FUNCTION app.voice_hung_up(p_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE tenant uuid := app.voice_system();
BEGIN
  UPDATE app.voice_session x SET hung_up_at = now() WHERE x.tenant_id = tenant AND x.id = p_session;
END
$$;

-- ---- reconciliation ------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.voice_calls_to_check()
RETURNS TABLE (id uuid, provider text, provider_ref text, credential_ref text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE tenant uuid := app.voice_system();
BEGIN
  RETURN QUERY
    WITH due AS (
      UPDATE app.voice_session s SET checked_at = now() WHERE s.tenant_id = tenant AND s.id IN (
        SELECT x.id FROM app.voice_session x WHERE x.tenant_id = tenant AND x.provider_ref IS NOT NULL
          AND x.config_id IS NOT NULL AND (x.checked_at IS NULL OR x.checked_at < now() - interval '10 minutes')
          AND (x.state = 'unknown' OR (x.state IN ('initializing', 'ringing', 'terminating')
               AND x.progressed_at < now() - interval '10 minutes'))
        LIMIT 20 FOR UPDATE SKIP LOCKED)
      RETURNING s.id, s.provider, s.provider_ref, s.config_id)
    SELECT d.id, d.provider, d.provider_ref, c.credential_ref FROM due d
    JOIN app.voice_provider_config c ON c.tenant_id = tenant AND c.id = d.config_id;
END
$$;

-- what the provider says a call is, when asked rather than told
CREATE FUNCTION app.voice_observed(p_session uuid, p_type text, p_detail text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.voice_system();
  s      app.voice_session;
  next   text := CASE p_type WHEN 'ringing' THEN 'ringing' WHEN 'answered' THEN 'connected' WHEN 'ended' THEN 'completed'
                             WHEN 'failed' THEN 'failed' END;
BEGIN
  SELECT * INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.id = p_session FOR UPDATE;
  IF NOT FOUND OR next IS NULL THEN RETURN 'unchanged'; END IF;
  IF next = 'completed' AND s.state IN ('initializing', 'ringing', 'connected', 'active', 'interrupted') THEN
    UPDATE app.voice_session x SET state = 'terminating' WHERE x.tenant_id = tenant AND x.id = s.id;
    s.state := 'terminating';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.voice_transition t WHERE t.from_state = s.state AND t.to_state = next) THEN
    RETURN 'unchanged';
  END IF;
  UPDATE app.voice_session x SET state = next,
    reconciliation = CASE WHEN s.state = 'unknown' THEN 'the provider was asked' ELSE x.reconciliation END,
    end_reason = CASE WHEN next IN ('completed', 'failed') THEN 'provider_' || coalesce(p_detail, p_type) ELSE x.end_reason END
  WHERE x.tenant_id = tenant AND x.id = s.id;
  RETURN next;
END
$$;

-- ---- from the internet, on the ingress role ------------------------------------------------------------------------------
-- What is needed to check a signature, and nothing about the workspace.
CREATE FUNCTION app.voice_webhook_context(p_config uuid) RETURNS TABLE (provider text, credential_ref text, forward_to text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.provider, c.credential_ref, app.voice_policy(c.tenant_id) ->> 'forwardTo'
  FROM app.voice_provider_config c WHERE c.id = p_config AND c.state IN ('active', 'suspended')
$$;

-- An incoming call, after its signature was checked. Either a session, or the reason it was turned away.
CREATE FUNCTION app.voice_inbound(p_config uuid, p_ref text, p_from text, p_to text, OUT session_id uuid, OUT refused text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c app.voice_provider_config;
BEGIN
  SELECT * INTO c FROM app.voice_provider_config x WHERE x.id = p_config AND x.state IN ('active', 'suspended');
  IF NOT FOUND THEN refused := 'unknown_destination'; RETURN; END IF;
  -- the number called must be one this workspace holds, active, with this provider
  IF NOT EXISTS (SELECT 1 FROM app.voice_resource r WHERE r.tenant_id = c.tenant_id AND r.provider = c.provider
                 AND r.type = 'telephone_number' AND r.state = 'active' AND r.external_ref = p_to) THEN
    refused := 'unknown_destination';
  ELSE
    BEGIN
      session_id := app.voice_open_inbound(p_config, c.provider, p_ref,
        CASE WHEN p_from ~ '^\+[1-9][0-9]{6,14}$' THEN p_from END);
      UPDATE app.voice_session x SET config_id = c.id, source_number = p_to
      WHERE x.tenant_id = c.tenant_id AND x.id = session_id AND x.config_id IS NULL;
    EXCEPTION WHEN object_not_in_prerequisite_state OR invalid_parameter_value THEN
      refused := CASE WHEN SQLERRM ~ '^[a-z_]{2,60}$' THEN SQLERRM ELSE 'refused' END;
    END;
  END IF;
  IF refused IS NOT NULL THEN
    INSERT INTO app.voice_rejection (tenant_id, provider, provider_ref, reason)
    VALUES (c.tenant_id, c.provider, p_ref, refused) ON CONFLICT DO NOTHING;
  END IF;
END
$$;

CREATE FUNCTION app.voice_media_event(p_config uuid, p_ref text, p_stream text, p_started boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.voice_connection_tenant(p_config, false);
  s      uuid;
BEGIN
  SELECT x.id INTO s FROM app.voice_session x WHERE x.tenant_id = tenant AND x.config_id = p_config AND x.provider_ref = p_ref;
  IF s IS NULL THEN RETURN; END IF;
  -- the record is made when the audio connection itself is accepted (004); a report can only close it
  IF NOT p_started THEN
    UPDATE app.voice_media m SET ended_at = coalesce(m.ended_at, now())
    WHERE m.tenant_id = tenant AND m.session_id = s AND m.stream_ref = p_stream;
  END IF;
END
$$;

CREATE FUNCTION platform.voice_set_daily_limit(p_operator uuid, p_tenant uuid, p_limit integer, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  UPDATE platform.voice_tenant SET daily_outbound_limit = p_limit, changed_by = p_operator, reason = p_reason, at = now()
  WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: enable the workspace first' USING ERRCODE = '22023'; END IF;
END
$$;

-- a call is asked for through voice_request_call, which holds consent, destination and frequency; nothing opens one directly
REVOKE EXECUTE ON FUNCTION app.voice_open_outbound(text, text, uuid, text) FROM mr_app;

REVOKE ALL ON FUNCTION app.voice_outbound_allowed(uuid, uuid, text, text, uuid), app.voice_request_call(text, uuid, text, text),
  app.voice_claim_dial(), app.voice_dial_result(uuid, text, text, text), app.voice_end_call(uuid, text), app.voice_calls_to_end(),
  app.voice_hung_up(uuid), app.voice_calls_to_check(), app.voice_observed(uuid, text, text), app.voice_webhook_context(uuid),
  app.voice_inbound(uuid, text, text, text), app.voice_media_event(uuid, text, text, boolean),
  platform.voice_set_daily_limit(uuid, uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_request_call(text, uuid, text, text), app.voice_claim_dial(),
  app.voice_dial_result(uuid, text, text, text), app.voice_end_call(uuid, text), app.voice_calls_to_end(), app.voice_hung_up(uuid),
  app.voice_calls_to_check(), app.voice_observed(uuid, text, text) TO mr_app;
GRANT EXECUTE ON FUNCTION app.voice_webhook_context(uuid), app.voice_inbound(uuid, text, text, text),
  app.voice_media_event(uuid, text, text, boolean) TO mr_ingress;
GRANT EXECUTE ON FUNCTION platform.voice_set_daily_limit(uuid, uuid, integer, text) TO mr_platform;

COMMIT;
