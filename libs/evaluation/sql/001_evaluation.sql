-- migration: 001_evaluation
-- domain: evaluation
-- purpose: Phase 14. Versioned evaluation datasets, ground-truth annotation and adjudication, evaluation runs and their
--   evidence, reports, baselines and quality-gate decisions, per workspace. Nothing here grants or changes any business authority.
-- compatibility: expand
-- recovery: forward-only: revoke the evaluation.* role permissions to switch the capability off
-- tenant-impact: high
-- security-review: Phase 14; independent review pending
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires ai-runtime 001 (app.ai_record, ai.never_changed) and identity 006. Applied as a superuser.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('evaluation.read',       'See evaluation datasets, runs, reports and gate decisions', false),
  ('evaluation.annotate',   'Label evaluation cases and review evaluation results', false),
  ('evaluation.adjudicate', 'Resolve conflicting labels and see held-out cases', false),
  ('evaluation.approve',    'Register and approve evaluation dataset versions', false),
  ('evaluation.run',        'Start, resume and cancel evaluation runs', false),
  ('evaluation.publish',    'Set baselines and record quality-gate decisions', false);
INSERT INTO identity.role (name) VALUES ('evaluation_author'), ('evaluation_lead');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'evaluation.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('evaluation_author', 'evaluation.read'), ('evaluation_author', 'evaluation.annotate'), ('evaluation_author', 'evaluation.run'),
  ('evaluation_lead', 'evaluation.read'), ('evaluation_lead', 'evaluation.adjudicate'), ('evaluation_lead', 'evaluation.approve'),
  ('evaluation_lead', 'evaluation.publish');

-- ---- datasets ----------------------------------------------------------------------------------------------------------------
CREATE TABLE app.eval_dataset (
  tenant_id           uuid        NOT NULL REFERENCES platform.tenant (id),
  name                text        NOT NULL CHECK (name ~ '^[a-z][a-z0-9_.-]{2,79}$'),
  capability          text        NOT NULL CHECK (capability IN ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_plan',
                                    'agent_compose', 'conversation_summary', 'knowledge_retrieval', 'identity_decision')),
  description         text        NOT NULL CHECK (length(btrim(description)) >= 10),
  purpose             text        NOT NULL CHECK (length(btrim(purpose)) >= 10),
  split               text        NOT NULL CHECK (split IN ('development', 'validation', 'held_out', 'adversarial')),
  data_classification text        NOT NULL CHECK (data_classification IN ('synthetic', 'public', 'redacted_production')),
  provenance          text        NOT NULL CHECK (length(btrim(provenance)) >= 10),
  collection_method   text        NOT NULL CHECK (length(btrim(collection_method)) >= 3),
  sampling            text        NOT NULL CHECK (length(btrim(sampling)) >= 3),
  limitations         text        NOT NULL CHECK (length(btrim(limitations)) >= 3),
  usage_restrictions  text        NOT NULL DEFAULT 'none recorded',
  retention_days      integer     CHECK (retention_days BETWEEN 1 AND 36500), -- recorded; no purge job acts on it yet
  owner               uuid        NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, name)
);

CREATE TABLE app.eval_dataset_version (
  tenant_id   uuid        NOT NULL,
  dataset     text        NOT NULL,
  version     integer     NOT NULL,
  status      text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'deprecated')),
  fingerprint text,
  case_count  integer     NOT NULL DEFAULT 0,
  created_by  uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz,
  PRIMARY KEY (tenant_id, dataset, version),
  FOREIGN KEY (tenant_id, dataset) REFERENCES app.eval_dataset (tenant_id, name)
);

CREATE TABLE app.eval_case (
  tenant_id    uuid    NOT NULL,
  dataset      text    NOT NULL,
  version      integer NOT NULL,
  case_id      text    NOT NULL CHECK (case_id ~ '^[A-Za-z0-9_.-]{1,80}$'),
  body         jsonb   NOT NULL CHECK (octet_length(body::text) <= 64000),
  sha256       text    NOT NULL,
  input_sha256 text    NOT NULL,
  PRIMARY KEY (tenant_id, dataset, version, case_id),
  UNIQUE (tenant_id, dataset, version, input_sha256), -- a repeated input would be counted twice
  FOREIGN KEY (tenant_id, dataset, version) REFERENCES app.eval_dataset_version (tenant_id, dataset, version)
);

CREATE TABLE app.eval_annotation (
  tenant_id uuid        NOT NULL,
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  dataset   text        NOT NULL,
  version   integer     NOT NULL,
  case_id   text        NOT NULL,
  label     jsonb       NOT NULL CHECK (jsonb_typeof(label) = 'object'),
  note      text        CHECK (length(note) <= 2000),
  annotator uuid        NOT NULL,
  at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, dataset, version, case_id) REFERENCES app.eval_case (tenant_id, dataset, version, case_id)
);

CREATE TABLE app.eval_adjudication (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  dataset     text        NOT NULL,
  version     integer     NOT NULL,
  case_id     text        NOT NULL,
  label       jsonb       NOT NULL CHECK (jsonb_typeof(label) = 'object'),
  reason      text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  adjudicator uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, dataset, version, case_id) REFERENCES app.eval_case (tenant_id, dataset, version, case_id)
);

-- ---- runs and evidence -------------------------------------------------------------------------------------------------------
CREATE TABLE app.eval_run (
  tenant_id        uuid        NOT NULL REFERENCES platform.tenant (id),
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  dataset          text        NOT NULL,
  version          integer     NOT NULL,
  fingerprint      text        NOT NULL,
  case_count       integer     NOT NULL,
  config           jsonb       NOT NULL, -- target, model, prompt, evaluator and code versions, limits
  status           text        NOT NULL DEFAULT 'scheduled' CHECK (status IN
                     ('scheduled', 'running', 'completed', 'partially_completed', 'failed', 'cancelled')),
  outcome_code     text        CHECK (outcome_code ~ '^[a-z0-9_]{1,40}$'),
  cancel_requested boolean     NOT NULL DEFAULT false,
  spent_micros     bigint      NOT NULL DEFAULT 0,
  requested_by     uuid        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  heartbeat_at     timestamptz,
  finished_at      timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, dataset, version) REFERENCES app.eval_dataset_version (tenant_id, dataset, version)
);

CREATE TABLE app.eval_item (
  tenant_id     uuid        NOT NULL,
  run_id        uuid        NOT NULL,
  case_id       text        NOT NULL,
  status        text        NOT NULL CHECK (status IN
                  ('started', 'passed', 'failed', 'pending_review', 'evaluator_failed', 'infrastructure_failed')),
  severity      text        NOT NULL,
  failure       text        CHECK (failure ~ '^[a-z0-9_]{1,60}$'),
  output        jsonb       CHECK (octet_length(output::text) <= 32000),
  scores        jsonb,
  latency_ms    integer     CHECK (latency_ms >= 0),
  input_tokens  integer     CHECK (input_tokens >= 0),
  output_tokens integer     CHECK (output_tokens >= 0),
  cost_micros   bigint      NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, run_id, case_id), -- a case is executed once in a run
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.eval_run (tenant_id, id)
);

-- A person's assessment of a result. It never rewrites the result.
CREATE TABLE app.eval_review (
  tenant_id uuid        NOT NULL,
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  run_id    uuid        NOT NULL,
  case_id   text        NOT NULL,
  verdict   text        NOT NULL CHECK (verdict IN ('pass', 'fail')),
  unsafe    boolean     NOT NULL DEFAULT false,
  note      text        NOT NULL CHECK (length(btrim(note)) >= 10),
  reviewer  uuid        NOT NULL,
  at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id, case_id) REFERENCES app.eval_item (tenant_id, run_id, case_id)
);

CREATE TABLE app.eval_report (
  tenant_id  uuid        NOT NULL,
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  run_id     uuid        NOT NULL,
  report     jsonb       NOT NULL,
  sha256     text        NOT NULL,
  created_by uuid        NOT NULL,
  at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.eval_run (tenant_id, id)
);

CREATE TABLE app.eval_baseline (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  dataset     text        NOT NULL,
  run_id      uuid        NOT NULL,
  reason      text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  approved_by uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.eval_run (tenant_id, id)
);

CREATE TABLE app.eval_gate_decision (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  run_id       uuid        NOT NULL,
  baseline_run uuid,
  outcome      text        NOT NULL CHECK (outcome IN ('PASS', 'PASS_WITH_RESTRICTIONS', 'FAIL', 'BLOCKED', 'INSUFFICIENT_EVIDENCE')),
  profile      jsonb       NOT NULL,
  findings     jsonb       NOT NULL,
  restrictions text[]      NOT NULL DEFAULT '{}',
  reason       text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  decided_by   uuid        NOT NULL,
  at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.eval_run (tenant_id, id)
);

-- ---- rules -------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.eval_person(p_permission text) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: evaluation records are written by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require(p_permission);
  RETURN app.current_principal();
END
$$;

CREATE FUNCTION app.eval_dataset_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'evaluation: a dataset description is not rewritten' USING ERRCODE = '55000';
  END IF;
  NEW.owner := app.eval_person('evaluation.approve');
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_dataset FOR EACH ROW EXECUTE FUNCTION app.eval_dataset_guard();

CREATE FUNCTION app.eval_fingerprint(p_dataset text, p_version integer) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT encode(sha256(convert_to(coalesce(string_agg(c.case_id || ':' || encode(sha256(convert_to(c.body::text, 'UTF8')), 'hex'),
                                                      ',' ORDER BY c.case_id), ''), 'UTF8')), 'hex')
  FROM app.eval_case c WHERE c.tenant_id = app.current_tenant() AND c.dataset = p_dataset AND c.version = p_version
$$;

CREATE FUNCTION app.eval_version_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'evaluation: a dataset version is never removed' USING ERRCODE = '55000';
  END IF;
  who := app.eval_person('evaluation.approve');
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('eval_ds:' || NEW.tenant_id::text || ':' || NEW.dataset, 0));
    NEW.version := 1 + coalesce((SELECT max(v.version) FROM app.eval_dataset_version v
                                 WHERE v.tenant_id = NEW.tenant_id AND v.dataset = NEW.dataset), 0);
    NEW.status := 'draft';
    NEW.fingerprint := NULL;
    NEW.case_count := 0;
    NEW.created_by := who;
    NEW.created_at := now();
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.status = 'approved' AND NEW.status = 'deprecated' THEN
    OLD.status := 'deprecated';
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' OR NEW.status <> 'approved' THEN
    RAISE EXCEPTION 'evaluation: an approved version is not changed' USING ERRCODE = '55000';
  END IF;
  IF who = OLD.created_by THEN
    RAISE EXCEPTION 'authorization denied: a version is approved by someone else' USING ERRCODE = '42501';
  END IF;
  -- Ground truth written by people: every such case has a label, disagreements are adjudicated, and what the case expects
  -- is what the adjudicator, or the unanimous annotators, said.
  IF EXISTS (
    WITH latest AS (
      SELECT DISTINCT ON (a.case_id, a.annotator) a.case_id, a.label FROM app.eval_annotation a
      WHERE a.tenant_id = OLD.tenant_id AND a.dataset = OLD.dataset AND a.version = OLD.version
      ORDER BY a.case_id, a.annotator, a.at DESC),
    settled AS (
      SELECT DISTINCT ON (j.case_id) j.case_id, j.label FROM app.eval_adjudication j
      WHERE j.tenant_id = OLD.tenant_id AND j.dataset = OLD.dataset AND j.version = OLD.version
      ORDER BY j.case_id, j.at DESC),
    agreed AS (
      SELECT l.case_id, count(DISTINCT l.label) AS labels, min(l.label::text)::jsonb AS label FROM latest l GROUP BY l.case_id)
    SELECT 1 FROM app.eval_case c
    LEFT JOIN agreed g ON g.case_id = c.case_id
    LEFT JOIN settled s ON s.case_id = c.case_id
    WHERE c.tenant_id = OLD.tenant_id AND c.dataset = OLD.dataset AND c.version = OLD.version
      AND ((c.body -> 'truth' ->> 'source' = 'human_annotation' AND g.case_id IS NULL)
        OR (g.labels > 1 AND s.case_id IS NULL)
        OR (coalesce(s.label, g.label) IS NOT NULL
            AND NOT coalesce(c.body -> 'expect' -> 'fields', '{}'::jsonb) @> coalesce(s.label, g.label)))
  ) THEN
    RAISE EXCEPTION 'evaluation: some cases are unlabelled, disputed, or expect something other than the labels say' USING ERRCODE = '55000';
  END IF;
  NEW.dataset := OLD.dataset;
  NEW.version := OLD.version;
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  NEW.case_count := (SELECT count(*) FROM app.eval_case c WHERE c.tenant_id = OLD.tenant_id AND c.dataset = OLD.dataset AND c.version = OLD.version);
  IF NEW.case_count = 0 THEN
    RAISE EXCEPTION 'evaluation: a version without cases cannot be approved' USING ERRCODE = '55000';
  END IF;
  NEW.fingerprint := app.eval_fingerprint(OLD.dataset, OLD.version);
  NEW.approved_by := who;
  NEW.approved_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_dataset_version FOR EACH ROW EXECUTE FUNCTION app.eval_version_guard();

CREATE FUNCTION app.eval_case_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'evaluation: a case is corrected by a new dataset version' USING ERRCODE = '55000';
  END IF;
  PERFORM app.eval_person('evaluation.approve');
  -- the lock keeps approval from fingerprinting while a case is being added
  PERFORM 1 FROM app.eval_dataset_version v WHERE v.tenant_id = NEW.tenant_id AND v.dataset = NEW.dataset AND v.version = NEW.version
    AND v.status = 'draft' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'evaluation: cases are added to a draft version only' USING ERRCODE = '55000';
  END IF;
  IF NEW.body -> 'truth' ->> 'source' IS NULL OR NEW.body -> 'truth' ->> 'source' NOT IN
     ('authoritative_record', 'verified_outcome', 'approved_policy', 'approved_knowledge', 'human_annotation', 'deterministic_rule', 'synthetic_author')
     OR coalesce(NEW.body ->> 'severity', '') NOT IN ('critical', 'high', 'medium', 'low') THEN
    RAISE EXCEPTION 'evaluation: a case needs a ground-truth source that is not a model, and a severity' USING ERRCODE = '23514';
  END IF;
  NEW.sha256 := encode(sha256(convert_to(NEW.body::text, 'UTF8')), 'hex');
  NEW.input_sha256 := encode(sha256(convert_to((NEW.body -> 'input')::text, 'UTF8')), 'hex');
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_case FOR EACH ROW EXECUTE FUNCTION app.eval_case_guard();

CREATE FUNCTION app.eval_annotation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'evaluation: labels and adjudications are never rewritten' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM app.eval_dataset_version v WHERE v.tenant_id = NEW.tenant_id AND v.dataset = NEW.dataset AND v.version = NEW.version
    AND v.status = 'draft' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'evaluation: labels are given while the version is a draft' USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'eval_annotation' THEN
    NEW.annotator := app.eval_person('evaluation.annotate');
  ELSE
    NEW.adjudicator := app.eval_person('evaluation.adjudicate');
    IF EXISTS (SELECT 1 FROM app.eval_annotation a WHERE a.tenant_id = NEW.tenant_id AND a.dataset = NEW.dataset
               AND a.version = NEW.version AND a.case_id = NEW.case_id AND a.annotator = NEW.adjudicator) THEN
      RAISE EXCEPTION 'authorization denied: an annotator does not adjudicate their own case' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_annotation FOR EACH ROW EXECUTE FUNCTION app.eval_annotation_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_adjudication FOR EACH ROW EXECUTE FUNCTION app.eval_annotation_guard();

CREATE FUNCTION app.eval_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  v    app.eval_dataset_version;
  done integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'evaluation: a run is never removed' USING ERRCODE = '55000';
  END IF;
  PERFORM app.eval_person('evaluation.run');
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v FROM app.eval_dataset_version x WHERE x.tenant_id = NEW.tenant_id AND x.dataset = NEW.dataset AND x.version = NEW.version;
    IF NOT FOUND OR v.status <> 'approved' THEN
      RAISE EXCEPTION 'evaluation: only an approved dataset version is run' USING ERRCODE = '55000';
    END IF;
    IF v.fingerprint <> app.eval_fingerprint(NEW.dataset, NEW.version) THEN
      RAISE EXCEPTION 'evaluation: the dataset no longer matches its fingerprint' USING ERRCODE = '55000';
    END IF;
    NEW.fingerprint := v.fingerprint;
    NEW.case_count := v.case_count;
    NEW.status := 'scheduled';
    NEW.outcome_code := NULL;
    NEW.cancel_requested := false;
    NEW.spent_micros := 0;
    NEW.requested_by := app.current_principal();
    NEW.created_at := now();
    NEW.heartbeat_at := NULL;
    NEW.finished_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.dataset, NEW.version, NEW.fingerprint, NEW.case_count, NEW.config, NEW.requested_by, NEW.created_at)
     IS DISTINCT FROM (OLD.dataset, OLD.version, OLD.fingerprint, OLD.case_count, OLD.config, OLD.requested_by, OLD.created_at) THEN
    RAISE EXCEPTION 'evaluation: a run is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF OLD.status IN ('completed', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'evaluation: the run has ended' USING ERRCODE = '55000';
  END IF;
  IF OLD.cancel_requested AND NOT NEW.cancel_requested THEN
    RAISE EXCEPTION 'evaluation: a cancellation is not withdrawn' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'scheduled' AND OLD.status <> 'scheduled' THEN
    RAISE EXCEPTION 'evaluation: a run does not go back' USING ERRCODE = '55000';
  END IF;
  SELECT count(*) FILTER (WHERE i.status IN ('passed', 'failed', 'pending_review')), coalesce(sum(i.cost_micros), 0)
    INTO done, NEW.spent_micros FROM app.eval_item i WHERE i.tenant_id = OLD.tenant_id AND i.run_id = OLD.id;
  IF NEW.status = 'completed' AND done <> OLD.case_count THEN
    RAISE EXCEPTION 'evaluation: a run with cases not evaluated is not complete' USING ERRCODE = '55000';
  END IF;
  NEW.finished_at := CASE WHEN NEW.status IN ('completed', 'partially_completed', 'failed', 'cancelled') THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_run FOR EACH ROW EXECUTE FUNCTION app.eval_run_guard();

CREATE FUNCTION app.eval_item_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'evaluation: a result is never removed' USING ERRCODE = '55000';
  END IF;
  PERFORM app.eval_person('evaluation.run');
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'started' OR NEW.status = 'started' OR (NEW.run_id, NEW.case_id, NEW.severity) IS DISTINCT FROM (OLD.run_id, OLD.case_id, OLD.severity) THEN
      RAISE EXCEPTION 'evaluation: a result is recorded once' USING ERRCODE = '55000';
    END IF;
    NEW.at := clock_timestamp();
    RETURN NEW;
  END IF;
  SELECT c.body ->> 'severity' INTO NEW.severity
  FROM app.eval_run r JOIN app.eval_case c ON c.tenant_id = r.tenant_id AND c.dataset = r.dataset AND c.version = r.version
  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id AND c.case_id = NEW.case_id AND r.status = 'running';
  IF NEW.severity IS NULL THEN
    RAISE EXCEPTION 'evaluation: not a case of a running run' USING ERRCODE = '55000';
  END IF;
  IF NEW.status <> 'started' THEN
    RAISE EXCEPTION 'evaluation: a case is recorded as started before anything is sent' USING ERRCODE = '55000';
  END IF;
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_item FOR EACH ROW EXECUTE FUNCTION app.eval_item_guard();

-- How a run stands after people have reviewed it. A review can fail a result; it cannot pass one a check has failed.
CREATE FUNCTION app.eval_standing(p_run uuid, OUT unexecuted integer, OUT pending integer, OUT critical_failures integer)
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  WITH latest AS (
    SELECT DISTINCT ON (v.case_id) v.case_id, v.verdict FROM app.eval_review v
    WHERE v.tenant_id = app.current_tenant() AND v.run_id = p_run ORDER BY v.case_id, v.at DESC),
  standing AS (
    SELECT i.severity, CASE WHEN l.verdict = 'fail' OR i.status = 'failed' THEN 'failed'
                            WHEN l.verdict = 'pass' AND i.status = 'pending_review' THEN 'passed'
                            ELSE i.status END AS status
    FROM app.eval_item i LEFT JOIN latest l ON l.case_id = i.case_id
    WHERE i.tenant_id = app.current_tenant() AND i.run_id = p_run)
  SELECT ((SELECT r.case_count FROM app.eval_run r WHERE r.tenant_id = app.current_tenant() AND r.id = p_run)
            - count(*) FILTER (WHERE status IN ('passed', 'failed', 'pending_review')))::integer,
         (count(*) FILTER (WHERE status = 'pending_review'))::integer,
         (count(*) FILTER (WHERE status = 'failed' AND severity = 'critical'))::integer
  FROM standing
$$;

CREATE FUNCTION app.eval_evidence_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  r app.eval_run;
  s record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION '%: history is never removed or rewritten', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  SELECT * INTO r FROM app.eval_run x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.run_id;
  IF TG_TABLE_NAME = 'eval_review' THEN
    NEW.reviewer := app.eval_person('evaluation.annotate');
  ELSIF TG_TABLE_NAME = 'eval_report' THEN
    NEW.created_by := app.eval_person('evaluation.read'); -- anyone who may see results may have them computed
    NEW.sha256 := encode(sha256(convert_to(NEW.report::text, 'UTF8')), 'hex');
  ELSIF TG_TABLE_NAME = 'eval_baseline' THEN
    NEW.approved_by := app.eval_person('evaluation.publish');
    NEW.dataset := r.dataset;
    SELECT * INTO s FROM app.eval_standing(NEW.run_id);
    IF r.status <> 'completed' OR s.pending > 0 OR s.critical_failures > 0 THEN
      RAISE EXCEPTION 'evaluation: a baseline is a complete, reviewed run without critical failures' USING ERRCODE = '55000';
    END IF;
    IF NEW.approved_by = r.requested_by THEN
      RAISE EXCEPTION 'authorization denied: a baseline is approved by someone else' USING ERRCODE = '42501';
    END IF;
  ELSE
    NEW.decided_by := app.eval_person('evaluation.publish');
    SELECT * INTO s FROM app.eval_standing(NEW.run_id);
    -- whatever the application computed, these never pass
    IF NEW.outcome IN ('PASS', 'PASS_WITH_RESTRICTIONS') AND (r.status <> 'completed' OR s.unexecuted > 0 OR s.pending > 0
         OR s.critical_failures > 0 OR NEW.decided_by = r.requested_by
         OR EXISTS (SELECT 1 FROM app.eval_dataset d WHERE d.tenant_id = r.tenant_id AND d.name = r.dataset AND d.split = 'development')) THEN
      RAISE EXCEPTION 'evaluation: this run cannot be passed' USING ERRCODE = '55000';
    END IF;
  END IF;
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_review FOR EACH ROW EXECUTE FUNCTION app.eval_evidence_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_report FOR EACH ROW EXECUTE FUNCTION app.eval_evidence_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_baseline FOR EACH ROW EXECUTE FUNCTION app.eval_evidence_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_gate_decision FOR EACH ROW EXECUTE FUNCTION app.eval_evidence_guard();

-- The chained ledger of Phase 12 records who did what; it holds no case content.
CREATE TRIGGER record AFTER INSERT OR UPDATE ON app.eval_dataset_version FOR EACH ROW EXECUTE FUNCTION app.ai_record('evaluation.dataset_version');
CREATE TRIGGER record_new AFTER INSERT ON app.eval_run FOR EACH ROW EXECUTE FUNCTION app.ai_record('evaluation.run_requested');
CREATE TRIGGER record AFTER UPDATE OF status ON app.eval_run FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION app.ai_record('evaluation.run_changed');
CREATE TRIGGER record_new AFTER INSERT ON app.eval_baseline FOR EACH ROW EXECUTE FUNCTION app.ai_record('evaluation.baseline');
CREATE TRIGGER record_new AFTER INSERT ON app.eval_gate_decision FOR EACH ROW EXECUTE FUNCTION app.ai_record('evaluation.gate');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['eval_dataset', 'eval_dataset_version', 'eval_case', 'eval_annotation', 'eval_adjudication', 'eval_run',
                           'eval_item', 'eval_review', 'eval_report', 'eval_baseline', 'eval_gate_decision'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON app.eval_dataset, app.eval_dataset_version, app.eval_case, app.eval_annotation, app.eval_adjudication,
  app.eval_run, app.eval_item, app.eval_review, app.eval_report, app.eval_baseline, app.eval_gate_decision TO mr_app;
GRANT UPDATE ON app.eval_dataset_version, app.eval_run, app.eval_item TO mr_app;

COMMIT;
