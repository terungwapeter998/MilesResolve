-- migration: 014_live_turns
-- domain: BC-07 ai-runtime
-- purpose: model requests made while a person is waiting on a live call. They cannot be queued tasks, so this admits and
--   records them under the same model register, provider switches, workspace policy and spend limits.
-- compatibility: expand
-- recovery: reversible: drop app.ai_live_request and the two functions
-- tenant-impact: high
-- security-review: not yet reviewed
-- Requires ai-runtime 010. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;
-- the columns the spend meter reads are named as on app.ai_attempt. No prompt and no answer.
CREATE TABLE app.ai_live_request (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  session_id      uuid        NOT NULL,
  model           text        NOT NULL,
  reserved_micros bigint      NOT NULL CHECK (reserved_micros >= 0),
  cost_micros     bigint      CHECK (cost_micros >= 0),
  input_tokens    integer,
  output_tokens   integer,
  outcome         text        CHECK (outcome ~ '^[a-z_]{1,40}$'),
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX ai_live_request_month ON app.ai_live_request (tenant_id, started_at);
RESET ROLE;

ALTER TABLE app.ai_live_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.ai_live_request FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app.ai_live_request FROM PUBLIC;
CREATE TRIGGER spend AFTER INSERT OR UPDATE ON app.ai_live_request FOR EACH ROW EXECUTE FUNCTION ai_meter.attempt_count();

-- Called only from another module's own SECURITY DEFINER function, which has established the workspace: granted to no role.
CREATE FUNCTION app.ai_live_admit(p_tenant uuid, p_session uuid, p_model text, p_input_tokens integer)
RETURNS TABLE (request_id uuid, provider text, model_id text, max_output_tokens integer, timeout_ms integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  p        app.ai_policy;
  m        ai.model;
  out_max  integer;
  reserve  bigint;
  spent    bigint;
  made     uuid;
BEGIN
  SELECT * INTO p FROM app.ai_policy x WHERE x.tenant_id = p_tenant FOR UPDATE; -- one admission at a time a workspace
  IF NOT FOUND OR NOT p.enabled THEN RAISE EXCEPTION 'ai_disabled' USING ERRCODE = '55000'; END IF;
  SELECT * INTO m FROM ai.model x WHERE x.id = p_model;
  IF NOT FOUND OR m.state NOT IN ('ACTIVE', 'DEGRADED') OR NOT ('structured_output' = ANY (m.capabilities))
     OR NOT (m.provider = ANY (p.providers))
     OR NOT EXISTS (SELECT 1 FROM ai.provider v WHERE v.id = m.provider AND v.state = 'ACTIVE') THEN
    RAISE EXCEPTION 'model_not_eligible' USING ERRCODE = '55000';
  END IF;
  -- what a caller says is personal data
  IF m.max_classification = 'public' OR p.max_classification = 'public'
     OR (p.max_retention_days IS NOT NULL AND coalesce(m.retention_days > p.max_retention_days, true))
     OR (cardinality(p.regions) > 0 AND NOT coalesce(m.region = ANY (p.regions), false)) THEN
    RAISE EXCEPTION 'model_not_allowed_by_policy' USING ERRCODE = '55000';
  END IF;
  IF m.input_micros_per_mtok IS NULL OR m.output_micros_per_mtok IS NULL THEN
    RAISE EXCEPTION 'model_price_unknown' USING ERRCODE = '55000';
  END IF;
  out_max := least(m.max_output_tokens, 1500);
  reserve := ceil((greatest(p_input_tokens, 1)::numeric * m.input_micros_per_mtok + out_max::numeric * m.output_micros_per_mtok) / 1000000);
  IF reserve > p.max_request_micros THEN RAISE EXCEPTION 'request_too_costly' USING ERRCODE = '55000'; END IF;
  SELECT coalesce((SELECT sum(coalesce(a.cost_micros, a.reserved_micros)) FROM app.ai_attempt a
                   WHERE a.tenant_id = p_tenant AND a.started_at >= date_trunc('month', now())), 0)
       + coalesce((SELECT sum(coalesce(r.cost_micros, r.reserved_micros)) FROM app.ai_live_request r
                   WHERE r.tenant_id = p_tenant AND r.started_at >= date_trunc('month', now())), 0) INTO spent;
  IF spent + reserve > p.monthly_budget_micros THEN RAISE EXCEPTION 'budget_exhausted' USING ERRCODE = '55000'; END IF;
  IF p.max_requests_per_day IS NOT NULL
     AND (SELECT count(*) FROM app.ai_attempt a WHERE a.tenant_id = p_tenant AND a.started_at >= date_trunc('day', now()))
       + (SELECT count(*) FROM app.ai_live_request r WHERE r.tenant_id = p_tenant AND r.started_at >= date_trunc('day', now()))
       >= p.max_requests_per_day THEN
    RAISE EXCEPTION 'daily_quota' USING ERRCODE = '55000';
  END IF;
  -- one call cannot run away: a person talking does not need this many answers
  IF (SELECT count(*) FROM app.ai_live_request r WHERE r.tenant_id = p_tenant AND r.session_id = p_session) >= 200 THEN
    RAISE EXCEPTION 'call_request_limit' USING ERRCODE = '55000';
  END IF;
  INSERT INTO app.ai_live_request (tenant_id, session_id, model, reserved_micros)
  VALUES (p_tenant, p_session, m.id, reserve) RETURNING id INTO made;
  RETURN QUERY SELECT made, m.provider, m.model_id, out_max, least(m.timeout_ms, 15000);
END
$$;

-- Without usage from the provider the whole reservation stands.
CREATE FUNCTION app.ai_live_settle(p_tenant uuid, p_request uuid, p_outcome text, p_input integer, p_output integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE app.ai_live_request r SET outcome = p_outcome, input_tokens = p_input, output_tokens = p_output, finished_at = now(),
    cost_micros = CASE WHEN p_input IS NULL OR p_output IS NULL THEN r.reserved_micros ELSE
      (SELECT ceil((p_input::numeric * m.input_micros_per_mtok + p_output::numeric * m.output_micros_per_mtok) / 1000000)
       FROM ai.model m WHERE m.id = r.model) END
  WHERE r.tenant_id = p_tenant AND r.id = p_request AND r.outcome IS NULL;
END
$$;

REVOKE ALL ON FUNCTION app.ai_live_admit(uuid, uuid, text, integer), app.ai_live_settle(uuid, uuid, text, integer, integer) FROM PUBLIC;

COMMIT;
