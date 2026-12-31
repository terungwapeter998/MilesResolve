-- migration: 003_publication_link
-- domain: evaluation
-- purpose: a passing Phase 14 gate decision can be recorded as the passed evaluation that model and route publication ask for,
--   with where it came from. The database reads the decision and run itself; the operator only names them.
-- compatibility: expand
-- recovery: reversible: drop the phase14 trigger and function, the three columns on ai.evaluation, the policies and grants
--   added here and ai.evaluation_workspace; rows already written remain ordinary evaluation rows
-- tenant-impact: high
-- security-review: the platform role may read gate decisions, runs, reviews and dataset splits of any workspace (no case
--   content); independent review pending
-- Requires evaluation 002 and ai-runtime 011. Applied as a superuser. Two-person publication of routes and models is unchanged.

BEGIN;

-- Which workspaces' gate decisions may stand as evidence. None until an operator names one: a workspace writes its own gate
-- profiles, so an operator has to vouch for it.
CREATE TABLE ai.evaluation_workspace (
  tenant_id  uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  trusted    boolean     NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid        NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.evaluation_workspace FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.evaluation_workspace FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.evaluation_workspace FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
REVOKE ALL ON ai.evaluation_workspace FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON ai.evaluation_workspace TO mr_platform;

ALTER TABLE ai.evaluation ADD COLUMN eval_tenant uuid, ADD COLUMN eval_run uuid, ADD COLUMN eval_decision uuid;

GRANT SELECT (tenant_id, id, run_id, outcome, profile, restrictions, at, decided_by) ON app.eval_gate_decision TO mr_platform;
GRANT SELECT (tenant_id, id, dataset, version, fingerprint, case_count, config, status, finished_at) ON app.eval_run TO mr_platform;
GRANT SELECT (tenant_id, name, split) ON app.eval_dataset TO mr_platform;
GRANT SELECT (tenant_id, run_id, verdict, at) ON app.eval_review TO mr_platform;
CREATE POLICY evidence ON app.eval_gate_decision FOR SELECT TO mr_platform USING (true);
CREATE POLICY evidence ON app.eval_dataset FOR SELECT TO mr_platform USING (true);
CREATE POLICY evidence ON app.eval_review FOR SELECT TO mr_platform USING (true);
-- app.eval_run already has a read policy for mr_platform (evaluation 002).

CREATE FUNCTION ai.evaluation_from_gate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  d record;
  r record;
BEGIN
  IF NEW.eval_decision IS NULL THEN
    IF NEW.eval_tenant IS NOT NULL OR NEW.eval_run IS NOT NULL THEN
      RAISE EXCEPTION 'evaluation: provenance names a gate decision' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT coalesce((SELECT w.trusted FROM ai.evaluation_workspace w WHERE w.tenant_id = NEW.eval_tenant), false) THEN
    RAISE EXCEPTION 'evaluation: that workspace is not named as a source of evidence' USING ERRCODE = '55000';
  END IF;
  SELECT g.run_id, g.outcome, g.profile, g.restrictions, g.at INTO d FROM app.eval_gate_decision g
   WHERE g.tenant_id = NEW.eval_tenant AND g.id = NEW.eval_decision;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'evaluation: no such gate decision' USING ERRCODE = '55000';
  END IF;
  -- A restricted pass is accepted when the restriction is a missing baseline, not when nothing was tried against the model.
  IF d.outcome NOT IN ('PASS', 'PASS_WITH_RESTRICTIONS') OR EXISTS
       (SELECT 1 FROM unnest(d.restrictions) x WHERE x LIKE 'no adversarial cases%') THEN
    RAISE EXCEPTION 'evaluation: only a pass that included adversarial cases is evidence' USING ERRCODE = '55000';
  END IF;
  SELECT x.dataset, x.version, x.fingerprint, x.case_count, x.config, x.status, x.finished_at INTO r FROM app.eval_run x
   WHERE x.tenant_id = NEW.eval_tenant AND x.id = d.run_id;
  IF r.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'evaluation: only a complete run is evidence' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM app.eval_dataset s WHERE s.tenant_id = NEW.eval_tenant AND s.name = r.dataset AND s.split = 'development') THEN
    RAISE EXCEPTION 'evaluation: development data is not evidence for release' USING ERRCODE = '55000';
  END IF;
  IF r.config ->> 'model' IS NULL OR r.config ->> 'capability' IS NULL OR r.config ->> 'promptVersion' IS NULL
     OR r.config ->> 'codeVersion' IS NULL THEN
    RAISE EXCEPTION 'evaluation: the run did not evaluate a model with a prompt' USING ERRCODE = '55000';
  END IF;
  -- The same model, task and prompt, and the prompt as it was run.
  IF NOT EXISTS (SELECT 1 FROM ai.prompt p WHERE p.task = r.config ->> 'capability' AND p.version = (r.config ->> 'promptVersion')::integer
                 AND encode(sha256(convert_to(p.system, 'UTF8')), 'hex') = r.config ->> 'promptSha256') THEN
    RAISE EXCEPTION 'evaluation: the run used another prompt text' USING ERRCODE = '55000';
  END IF;
  -- Nothing learned since may be passed over: a later decision on this run, a later failing review, a later failure of the
  -- same model, task and prompt, here or in the ordinary record.
  IF EXISTS (SELECT 1 FROM app.eval_gate_decision n WHERE n.tenant_id = NEW.eval_tenant AND n.run_id = d.run_id AND n.at > d.at)
     OR EXISTS (SELECT 1 FROM app.eval_review v WHERE v.tenant_id = NEW.eval_tenant AND v.run_id = d.run_id AND v.verdict = 'fail'
                AND v.at > d.at)
     OR EXISTS (SELECT 1 FROM app.eval_gate_decision n JOIN app.eval_run o ON o.tenant_id = n.tenant_id AND o.id = n.run_id
                WHERE n.tenant_id = NEW.eval_tenant AND n.outcome = 'FAIL' AND n.at > d.at AND o.config ->> 'model' = r.config ->> 'model'
                  AND o.config ->> 'capability' = r.config ->> 'capability' AND o.config ->> 'promptVersion' = r.config ->> 'promptVersion')
     OR EXISTS (SELECT 1 FROM ai.evaluation e WHERE e.model = r.config ->> 'model' AND e.task = r.config ->> 'capability'
                AND e.prompt_version = (r.config ->> 'promptVersion')::integer AND NOT e.passed AND e.at > r.finished_at) THEN
    RAISE EXCEPTION 'evaluation: something newer contradicts this decision' USING ERRCODE = '55000';
  END IF;
  -- Everything is taken from the records, whatever the statement said.
  NEW.model := r.config ->> 'model';
  NEW.task := r.config ->> 'capability';
  NEW.prompt_version := (r.config ->> 'promptVersion')::integer;
  NEW.dataset_version := r.dataset || '@' || r.version || ':' || left(r.fingerprint, 12);
  NEW.code_version := r.config ->> 'codeVersion';
  NEW.samples := r.case_count;
  NEW.metrics := jsonb_build_object('source', 'phase14', 'outcome', d.outcome, 'restrictions', to_jsonb(d.restrictions),
    'profile', jsonb_build_object('name', d.profile -> 'name', 'version', d.profile -> 'version'));
  NEW.passed := true;
  NEW.eval_run := d.run_id;
  NEW.at := r.finished_at; -- when the evidence was gathered, so re-enabling a disabled model needs a newer run
  RETURN NEW;
END
$$;
-- "phase14" sorts after operator_write, so the operator has been authenticated by the time this runs.
CREATE TRIGGER phase14 BEFORE INSERT ON ai.evaluation FOR EACH ROW EXECUTE FUNCTION ai.evaluation_from_gate();

COMMIT;
