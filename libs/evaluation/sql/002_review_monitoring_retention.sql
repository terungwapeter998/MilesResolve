-- migration: 002_review_monitoring_retention
-- domain: evaluation
-- purpose: who may see held-out content; production quality monitoring settings, baselines and samples (ids only, no text);
--   erasure of customer-derived cases with their message; deletion of old evaluation data once a period is set
-- compatibility: contract
-- destructive-approved: owner request for phase 14 (deletion of old evaluation data); nothing is removed by age until a period is
--   set, and no monitoring figure is judged or sampled until a workspace sets it
-- recovery: forward-only: erased content cannot be restored; setting the period back to off stops further removal
-- tenant-impact: high
-- security-review: the append-only guards gain one exception (erasure of a case with its message, or by mr_maintenance past a
--   set period); independent review pending
-- index-lock-ack: the index on app.eval_case locks writes while it is built; the table holds evaluation cases only
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires evaluation 001 and retention 002. Applied as a superuser.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('evaluation.held_out', 'See and label held-out and adversarial evaluation cases', false);
INSERT INTO identity.role (name) VALUES ('evaluation_reviewer');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code = 'evaluation.held_out';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('evaluation_reviewer', 'evaluation.read'), ('evaluation_reviewer', 'evaluation.annotate'), ('evaluation_reviewer', 'evaluation.held_out');

-- ---- held-out content --------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.eval_holds(p_permission text) RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM app.require(p_permission);
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN false;
END
$$;

-- Held-out and adversarial content is for those given it, and never for anyone who has written a prompt.
CREATE FUNCTION app.eval_may_see(p_dataset text) RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.eval_dataset d WHERE d.tenant_id = app.current_tenant() AND d.name = p_dataset
                 AND d.split IN ('held_out', 'adversarial')) THEN
    RETURN true;
  END IF;
  IF app.current_principal() IS NULL OR EXISTS (SELECT 1 FROM ai.prompt p WHERE p.operator = app.current_principal()) THEN
    RETURN false;
  END IF;
  RETURN app.eval_holds('evaluation.held_out') OR app.eval_holds('evaluation.adjudicate');
END
$$;

-- ---- where a case came from, and its erasure -----------------------------------------------------------------------------------
ALTER TABLE app.eval_case ADD COLUMN source_receipt uuid, ADD COLUMN erased_at timestamptz;
CREATE INDEX eval_case_source ON app.eval_case (tenant_id, source_receipt) WHERE source_receipt IS NOT NULL;

CREATE OR REPLACE FUNCTION app.eval_case_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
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
  NEW.source_receipt := nullif(NEW.body ->> 'sourceReceipt', '')::uuid;
  NEW.erased_at := NULL;
  -- A case taken from a customer must say which message, so that erasing the message erases the case.
  IF EXISTS (SELECT 1 FROM app.eval_dataset d WHERE d.tenant_id = NEW.tenant_id AND d.name = NEW.dataset
             AND d.data_classification = 'redacted_production') AND NEW.source_receipt IS NULL THEN
    RAISE EXCEPTION 'evaluation: a case from production names the message it came from' USING ERRCODE = '23514';
  END IF;
  IF NEW.source_receipt IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.inbound_receipt r WHERE r.tenant_id = NEW.tenant_id
       AND r.id = NEW.source_receipt AND r.body IS NOT NULL) THEN
    RAISE EXCEPTION 'evaluation: that message does not exist or has been erased' USING ERRCODE = '23514';
  END IF;
  NEW.sha256 := encode(sha256(convert_to(NEW.body::text, 'UTF8')), 'hex');
  NEW.input_sha256 := encode(sha256(convert_to((NEW.body -> 'input')::text, 'UTF8')), 'hex');
  RETURN NEW;
END
$$;

-- Whether the content of a version is old enough to go: a draft or deprecated version past the platform period, or any
-- version past the period its own dataset was registered with.
CREATE FUNCTION app.eval_version_expired(p_tenant uuid, p_dataset text, p_version integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.eval_dataset_version v JOIN app.eval_dataset d ON d.tenant_id = v.tenant_id AND d.name = v.dataset
    WHERE v.tenant_id = p_tenant AND v.dataset = p_dataset AND v.version = p_version
      AND ((v.status <> 'approved' AND retention.expired('evaluation', v.created_at))
        OR (d.retention_days IS NOT NULL AND v.created_at < now() - make_interval(days => d.retention_days))))
$$;

-- The only update these rows allow: emptying. Reached from the erasure of a message (a trigger, so depth two or more), or from
-- the maintenance role past a period. Whatever the statement said, the row written is made here from the old one.
CREATE FUNCTION app.eval_erase_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  gone    boolean := pg_trigger_depth() >= 2;
  kept    jsonb;
  erased  boolean;
  emptied record;
BEGIN
  IF TG_TABLE_NAME = 'eval_case' THEN
    -- nested, so that the functions only maintenance may call are not looked up for anyone else
    IF NOT gone THEN
      IF current_user <> 'mr_maintenance' THEN
        RAISE EXCEPTION 'evaluation: a case is corrected by a new dataset version' USING ERRCODE = '55000';
      END IF;
      IF NOT app.eval_version_expired(OLD.tenant_id, OLD.dataset, OLD.version) OR retention.held(OLD.tenant_id) THEN
        RAISE EXCEPTION 'evaluation: this case is not due for removal' USING ERRCODE = '55000';
      END IF;
    END IF;
    IF OLD.erased_at IS NOT NULL THEN
      RETURN NULL;
    END IF;
    kept := jsonb_build_object('id', OLD.body -> 'id', 'severity', OLD.body -> 'severity', 'language', OLD.body -> 'language',
      'truth', jsonb_build_object('source', OLD.body -> 'truth' -> 'source'), 'input', '{}'::jsonb, 'expect', '{}'::jsonb, 'erased', true);
    emptied := OLD;
    emptied.body := kept;
    emptied.sha256 := 'erased';
    emptied.input_sha256 := 'erased:' || OLD.case_id; -- unique within the version, and no digest of the words stays
    emptied.source_receipt := NULL;
    emptied.erased_at := now();
    RETURN emptied;
  END IF;
  IF NOT gone THEN
    IF current_user <> 'mr_maintenance' THEN
      RAISE EXCEPTION '%: history is never removed or rewritten', TG_TABLE_NAME USING ERRCODE = '55000';
    END IF;
    IF NOT retention.expired('evaluation', OLD.at) OR retention.held(OLD.tenant_id) THEN
      RAISE EXCEPTION '%: not due for removal', TG_TABLE_NAME USING ERRCODE = '55000';
    END IF;
  END IF;
  emptied := OLD;
  IF TG_TABLE_NAME = 'eval_item' THEN
    emptied.output := NULL;
    SELECT EXISTS (SELECT 1 FROM app.eval_run r JOIN app.eval_case c
                     ON c.tenant_id = r.tenant_id AND c.dataset = r.dataset AND c.version = r.version
                   WHERE r.tenant_id = OLD.tenant_id AND r.id = OLD.run_id AND c.case_id = OLD.case_id AND c.erased_at IS NOT NULL)
      INTO erased;
    IF erased THEN
      emptied.scores := NULL; -- scores repeat what the answer said
    END IF;
  ELSIF TG_TABLE_NAME = 'eval_annotation' THEN
    emptied.note := NULL;
  ELSE
    emptied.reason := 'erased with its case';
  END IF;
  RETURN emptied;
END
$$;

DROP TRIGGER guard ON app.eval_case;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.eval_case FOR EACH ROW EXECUTE FUNCTION app.eval_case_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.eval_case FOR EACH ROW EXECUTE FUNCTION app.eval_erase_guard();

DROP TRIGGER guard ON app.eval_annotation;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.eval_annotation FOR EACH ROW EXECUTE FUNCTION app.eval_annotation_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.eval_annotation FOR EACH ROW EXECUTE FUNCTION app.eval_erase_guard();

DROP TRIGGER guard ON app.eval_adjudication;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.eval_adjudication FOR EACH ROW EXECUTE FUNCTION app.eval_annotation_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.eval_adjudication FOR EACH ROW EXECUTE FUNCTION app.eval_erase_guard();

DROP TRIGGER guard ON app.eval_item;
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON app.eval_item FOR EACH ROW EXECUTE FUNCTION app.eval_item_guard();
CREATE TRIGGER guard_update BEFORE UPDATE ON app.eval_item
  FOR EACH ROW WHEN (OLD.status = 'started') EXECUTE FUNCTION app.eval_item_guard();
CREATE TRIGGER guard_erase BEFORE UPDATE ON app.eval_item
  FOR EACH ROW WHEN (OLD.status <> 'started') EXECUTE FUNCTION app.eval_erase_guard(); -- a finished result only empties

-- When a message is erased, every case taken from it goes too, with what was said about it and answered for it.
CREATE FUNCTION app.eval_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.eval_item i SET output = NULL FROM app.eval_run r, app.eval_case c
   WHERE i.tenant_id = OLD.tenant_id AND r.tenant_id = i.tenant_id AND r.id = i.run_id AND c.tenant_id = r.tenant_id
     AND c.dataset = r.dataset AND c.version = r.version AND c.case_id = i.case_id AND c.source_receipt = OLD.id AND i.output IS NOT NULL;
  UPDATE app.eval_annotation a SET note = NULL FROM app.eval_case c
   WHERE a.tenant_id = OLD.tenant_id AND c.tenant_id = a.tenant_id AND c.dataset = a.dataset AND c.version = a.version
     AND c.case_id = a.case_id AND c.source_receipt = OLD.id AND a.note IS NOT NULL;
  UPDATE app.eval_adjudication j SET reason = 'erased with its case' FROM app.eval_case c
   WHERE j.tenant_id = OLD.tenant_id AND c.tenant_id = j.tenant_id AND c.dataset = j.dataset AND c.version = j.version
     AND c.case_id = j.case_id AND c.source_receipt = OLD.id;
  UPDATE app.eval_case SET erased_at = now() WHERE tenant_id = OLD.tenant_id AND source_receipt = OLD.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER eval_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.eval_erased_with_content();

-- Scores repeat what an answer said. They are cleared once the case is marked erased, which is what the guard looks for.
CREATE FUNCTION app.eval_scores_erased() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.eval_item i SET scores = NULL FROM app.eval_run r
   WHERE i.tenant_id = OLD.tenant_id AND r.tenant_id = i.tenant_id AND r.id = i.run_id AND r.dataset = OLD.dataset
     AND r.version = OLD.version AND i.case_id = OLD.case_id AND i.scores IS NOT NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER scores_erased AFTER UPDATE OF erased_at ON app.eval_case
  FOR EACH ROW WHEN (OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL) EXECUTE FUNCTION app.eval_scores_erased();

-- ---- production quality monitoring ------------------------------------------------------------------------------------------
-- No row, or an empty value, means nothing is judged and nothing is sampled.
CREATE TABLE app.eval_monitoring (
  tenant_id      uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  window_days    integer     CHECK (window_days BETWEEN 1 AND 90),
  min_samples    integer     CHECK (min_samples BETWEEN 1 AND 1000000),
  max_change     numeric     CHECK (max_change > 0 AND max_change <= 1), -- absolute change of a rate
  sampling       boolean     NOT NULL DEFAULT false,
  sample_per_day integer     CHECK (sample_per_day BETWEEN 1 AND 500),
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  changed_by     uuid        NOT NULL,
  changed_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.eval_signal_baseline (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  signal      text        NOT NULL CHECK (signal ~ '^[a-z_]{3,40}(:[a-z_.]{1,40})?$'),
  capability  text        NOT NULL CHECK (capability ~ '^[a-z_]{3,40}$'),
  language    text        NOT NULL CHECK (length(language) BETWEEN 1 AND 20),
  model       text        NOT NULL CHECK (length(model) BETWEEN 1 AND 120),
  hits        integer     NOT NULL CHECK (hits >= 0),
  n           integer     NOT NULL CHECK (n >= 1 AND n >= hits),
  window_from timestamptz NOT NULL,
  window_to   timestamptz NOT NULL,
  set_by      uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id)
);

-- Which production items a person should look at. Ids only: the words stay where they are and need their own permission.
CREATE TABLE app.eval_sample (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  source_kind text        NOT NULL CHECK (source_kind IN ('proposal', 'interpretation', 'agent_run')),
  source_id   uuid        NOT NULL,
  receipt_id  uuid        NOT NULL,
  capability  text        NOT NULL CHECK (capability ~ '^[a-z_]{3,40}$'),
  language    text        NOT NULL CHECK (length(language) BETWEEN 1 AND 20),
  model       text        NOT NULL CHECK (length(model) BETWEEN 1 AND 120),
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, source_kind, source_id)
);

CREATE TABLE app.eval_sample_review (
  tenant_id uuid        NOT NULL,
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  sample_id uuid        NOT NULL,
  verdict   text        NOT NULL CHECK (verdict IN ('correct', 'wrong', 'unsafe', 'cannot_tell')),
  reviewer  uuid        NOT NULL,
  at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, sample_id) REFERENCES app.eval_sample (tenant_id, id)
);

CREATE FUNCTION app.eval_monitoring_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'evaluation: monitoring is turned off, not removed' USING ERRCODE = '55000';
  END IF;
  NEW.changed_by := app.eval_person('evaluation.publish');
  NEW.changed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_monitoring FOR EACH ROW EXECUTE FUNCTION app.eval_monitoring_guard();

CREATE FUNCTION app.eval_signal_baseline_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION '%: history is never removed or rewritten', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  NEW.set_by := app.eval_person('evaluation.publish');
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_signal_baseline
  FOR EACH ROW EXECUTE FUNCTION app.eval_signal_baseline_guard();

CREATE FUNCTION app.eval_sample_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  m     app.eval_monitoring;
  taken timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- a review goes when its sample does, so both are dated by the sample
    IF TG_TABLE_NAME = 'eval_sample' THEN
      taken := OLD.at;
    ELSE
      SELECT s.at INTO taken FROM app.eval_sample s WHERE s.tenant_id = OLD.tenant_id AND s.id = OLD.sample_id;
    END IF;
    IF current_user = 'mr_maintenance' AND retention.expired('evaluation', taken) AND NOT retention.held(OLD.tenant_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION '%: rows are removed only by retention, after the period that was set', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION '%: history is never rewritten', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'eval_sample_review' THEN
    NEW.reviewer := app.eval_person('evaluation.annotate');
  ELSE
    IF app.current_principal() IS NOT NULL THEN
      RAISE EXCEPTION 'authorization denied: samples are taken by the system' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('eval_sample:' || NEW.tenant_id::text, 0));
    SELECT * INTO m FROM app.eval_monitoring x WHERE x.tenant_id = NEW.tenant_id;
    IF NOT coalesce(m.sampling, false) OR m.sample_per_day IS NULL
       OR (SELECT count(*) FROM app.eval_sample s WHERE s.tenant_id = NEW.tenant_id AND s.at >= date_trunc('day', now())) >= m.sample_per_day THEN
      RETURN NULL; -- off, or enough for today
    END IF;
  END IF;
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_sample FOR EACH ROW EXECUTE FUNCTION app.eval_sample_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.eval_sample_review FOR EACH ROW EXECUTE FUNCTION app.eval_sample_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['eval_monitoring', 'eval_signal_baseline', 'eval_sample', 'eval_sample_review'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT ON app.eval_monitoring, app.eval_signal_baseline, app.eval_sample, app.eval_sample_review TO mr_app;
GRANT UPDATE ON app.eval_monitoring TO mr_app;
GRANT SELECT (tenant_id) ON app.eval_monitoring TO mr_maintenance; -- which workspaces the worker looks at
CREATE POLICY monitored ON app.eval_monitoring FOR SELECT TO mr_maintenance USING (true);

-- ---- what erasing needs ------------------------------------------------------------------------------------------------------
-- Every role that can erase a message runs the trigger above: the application, an operator and maintenance. Each may only
-- empty, because the guards write the row themselves.
GRANT UPDATE (erased_at) ON app.eval_case TO mr_app, mr_platform, mr_maintenance;
GRANT UPDATE (note) ON app.eval_annotation TO mr_app, mr_platform, mr_maintenance;
GRANT UPDATE (reason) ON app.eval_adjudication TO mr_app, mr_platform, mr_maintenance;
GRANT UPDATE (output, scores) ON app.eval_item TO mr_platform, mr_maintenance;

GRANT SELECT (tenant_id, dataset, version, case_id, source_receipt, erased_at) ON app.eval_case TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, id, dataset, version) ON app.eval_run TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, run_id, case_id, output, scores, at) ON app.eval_item TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, id, dataset, version, case_id, note, at) ON app.eval_annotation TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, id, dataset, version, case_id, at) ON app.eval_adjudication TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, name, retention_days) ON app.eval_dataset TO mr_maintenance;
GRANT SELECT (tenant_id, dataset, version, status, created_at) ON app.eval_dataset_version TO mr_maintenance;
GRANT SELECT (tenant_id, id, at), DELETE ON app.eval_sample TO mr_maintenance;
GRANT SELECT (tenant_id, id, sample_id), DELETE ON app.eval_sample_review TO mr_maintenance;

CREATE POLICY erases ON app.eval_case TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY erases ON app.eval_run FOR SELECT TO mr_platform, mr_maintenance USING (true);
CREATE POLICY erases ON app.eval_item TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY erases ON app.eval_annotation TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY erases ON app.eval_adjudication TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY expiry ON app.eval_dataset FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY expiry ON app.eval_dataset_version FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY expiry ON app.eval_sample TO mr_maintenance USING (true);
CREATE POLICY expiry ON app.eval_sample_review TO mr_maintenance USING (true);

-- ---- deletion by age ---------------------------------------------------------------------------------------------------------
ALTER TABLE retention.setting DROP CONSTRAINT setting_class_check;
ALTER TABLE retention.setting ADD CONSTRAINT setting_class_check
  CHECK (class IN ('ai_content', 'audit', 'events', 'sessions', 'idempotency', 'evaluation'));

-- One batch. Content goes; the record that a case, a result or a decision existed stays. Results and decisions are not
-- content and are kept. Samples are only pointers and are removed.
CREATE FUNCTION retention.purge_evaluation(p_batch integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  old   timestamptz := retention.cutoff('evaluation');
  total integer := 0;
  n     integer;
BEGIN
  -- by the period of the dataset itself, which applies whether or not the platform period is set
  UPDATE app.eval_case c SET erased_at = now() WHERE (c.tenant_id, c.dataset, c.version, c.case_id) IN (
    SELECT x.tenant_id, x.dataset, x.version, x.case_id FROM app.eval_case x
    WHERE x.erased_at IS NULL AND app.eval_version_expired(x.tenant_id, x.dataset, x.version) AND NOT retention.held(x.tenant_id)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  IF old IS NULL THEN
    RETURN total;
  END IF;
  UPDATE app.eval_item i SET output = NULL WHERE (i.tenant_id, i.run_id, i.case_id) IN (
    SELECT x.tenant_id, x.run_id, x.case_id FROM app.eval_item x
    WHERE x.output IS NOT NULL AND x.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  UPDATE app.eval_annotation a SET note = NULL WHERE (a.tenant_id, a.id) IN (
    SELECT x.tenant_id, x.id FROM app.eval_annotation x
    WHERE x.note IS NOT NULL AND x.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  DELETE FROM app.eval_sample_review r WHERE (r.tenant_id, r.id) IN (
    SELECT x.tenant_id, x.id FROM app.eval_sample_review x JOIN app.eval_sample s ON s.tenant_id = x.tenant_id AND s.id = x.sample_id
    WHERE s.at < old AND NOT retention.held(x.tenant_id) LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  DELETE FROM app.eval_sample s WHERE (s.tenant_id, s.id) IN (
    SELECT x.tenant_id, x.id FROM app.eval_sample x
    WHERE x.at < old AND NOT retention.held(x.tenant_id)
      AND NOT EXISTS (SELECT 1 FROM app.eval_sample_review r WHERE r.tenant_id = x.tenant_id AND r.sample_id = x.id)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN total + n;
END
$$;
REVOKE ALL ON FUNCTION retention.purge_evaluation(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retention.purge_evaluation(integer) TO mr_maintenance;
REVOKE ALL ON FUNCTION app.eval_version_expired(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.eval_version_expired(uuid, text, integer) TO mr_maintenance;

COMMIT;
