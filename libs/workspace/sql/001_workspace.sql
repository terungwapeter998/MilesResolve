-- migration: 001_workspace
-- domain: workspace
-- purpose: Phase 21. What the people's workspace itself owns: the names colleagues are shown by, personal preferences,
--   workspace settings, quality reviews of casework, and feedback on assistance. Cases and everything about them stay in support.
-- compatibility: expand
-- recovery: forward-only: the console's workspace routes are the only writers
-- tenant-impact: high
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: row security statements for the tables of this file, names fixed
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires support 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('support.review', 'Review colleagues'' casework and write coaching notes', false);
INSERT INTO identity.role_permission (role, permission) VALUES ('tenant_admin', 'support.review'), ('support_manager', 'support.review');

CREATE SCHEMA workspace;
REVOKE ALL ON SCHEMA workspace FROM PUBLIC;
GRANT USAGE ON SCHEMA workspace TO mr_app;
GRANT USAGE, CREATE ON SCHEMA workspace TO mr_owner;

SET ROLE mr_owner;

CREATE TABLE app.workspace_person ( -- the name a person chose to be shown by; identity stays with the principal id
  tenant_id    uuid NOT NULL REFERENCES platform.tenant (id),
  principal_id uuid NOT NULL,
  display_name text NOT NULL CHECK (display_name = btrim(display_name) AND length(display_name) BETWEEN 2 AND 60),
  PRIMARY KEY (tenant_id, principal_id)
);
CREATE UNIQUE INDEX workspace_person_name ON app.workspace_person (tenant_id, lower(display_name));

CREATE TABLE app.workspace_preference (
  tenant_id       uuid NOT NULL REFERENCES platform.tenant (id),
  principal_id    uuid NOT NULL,
  -- escalations and breaches cannot be muted
  muted           text[] NOT NULL DEFAULT '{}' CHECK (muted <@ ARRAY['assigned', 'customer_reply', 'reopened', 'mention', 'request_answered']),
  refresh_seconds integer NOT NULL DEFAULT 30 CHECK (refresh_seconds BETWEEN 15 AND 600),
  saved_views     jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(saved_views) = 'array' AND octet_length(saved_views::text) <= 4000),
  PRIMARY KEY (tenant_id, principal_id)
);

CREATE TABLE app.workspace_settings (
  tenant_id          uuid PRIMARY KEY REFERENCES platform.tenant (id),
  assist_enabled     boolean NOT NULL DEFAULT true,  -- the assistance panel; model use is still governed by the AI policy
  stale_hours        integer NOT NULL DEFAULT 24 CHECK (stale_hours BETWEEN 1 AND 720),
  unassigned_alert   integer NOT NULL DEFAULT 10 CHECK (unassigned_alert BETWEEN 1 AND 100000),
  approval_age_hours integer NOT NULL DEFAULT 4 CHECK (approval_age_hours BETWEEN 1 AND 720),
  version            integer NOT NULL DEFAULT 1
);

CREATE TABLE app.case_review ( -- written by a person about a person's work on one case; no model scores anyone
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id    uuid NOT NULL,
  reviewed   uuid NOT NULL,
  reviewer   uuid NOT NULL,
  accuracy   text NOT NULL CHECK (accuracy IN ('met', 'partly', 'not_met', 'not_applicable')),
  process    text NOT NULL CHECK (process IN ('met', 'partly', 'not_met', 'not_applicable')),
  tone       text NOT NULL CHECK (tone IN ('met', 'partly', 'not_met', 'not_applicable')),
  coaching   text NOT NULL CHECK (length(btrim(coaching)) BETWEEN 10 AND 4000),
  state      text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'shared', 'acknowledged')),
  response   text CHECK (length(response) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  shared_at  timestamptz,
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, case_id, reviewed, reviewer),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id),
  CHECK (reviewer <> reviewed)
);

CREATE TABLE app.assist_feedback (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id      uuid NOT NULL,
  subject_kind text NOT NULL CHECK (subject_kind IN ('proposal', 'interpretation', 'from_records')),
  subject_id   uuid, -- the proposal or interpretation
  verdict      text NOT NULL CHECK (verdict IN ('useful', 'not_useful', 'wrong', 'unsafe')),
  reason       text CHECK (length(reason) <= 500),
  by           uuid NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);

CREATE FUNCTION workspace.settings_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('support.configure');
  IF TG_OP = 'UPDATE' THEN NEW.version := OLD.version + 1; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a_settings BEFORE INSERT OR UPDATE ON app.workspace_settings FOR EACH ROW EXECUTE FUNCTION workspace.settings_guard();

CREATE FUNCTION workspace.review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a review is a person''s' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('support.review');
    -- only work the person actually did on a case the reviewer can see
    IF NOT EXISTS (SELECT 1 FROM app.case_history h WHERE h.tenant_id = NEW.tenant_id AND h.case_id = NEW.case_id AND h.actor = NEW.reviewed) THEN
      RAISE EXCEPTION 'review: that person did nothing on this case' USING ERRCODE = '23514';
    END IF;
    NEW.reviewer := who;
    NEW.state := 'draft';
    NEW.response := NULL;
    NEW.created_at := now();
    NEW.shared_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.case_id, NEW.reviewed, NEW.reviewer) IS DISTINCT FROM (OLD.case_id, OLD.reviewed, OLD.reviewer) THEN
    RAISE EXCEPTION 'review: who and what was reviewed is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF who = OLD.reviewer AND OLD.state = 'draft' AND NEW.state IN ('draft', 'shared') THEN
    PERFORM app.require('support.review');
    NEW.response := NULL;
    IF NEW.state = 'shared' THEN NEW.shared_at := now(); END IF;
  ELSIF who = OLD.reviewed AND OLD.state = 'shared' AND NEW.state = 'acknowledged'
        AND (to_jsonb(NEW) - 'state' - 'response') = (to_jsonb(OLD) - 'state' - 'response') THEN
    NULL; -- the person reviewed answers, and changes nothing else
  ELSE
    RAISE EXCEPTION 'review: that change is not for you to make' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a_review BEFORE INSERT OR UPDATE ON app.case_review FOR EACH ROW EXECUTE FUNCTION workspace.review_guard();

CREATE FUNCTION workspace.feedback_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('support.work');
  NEW.by := app.current_principal();
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER a_feedback BEFORE INSERT ON app.assist_feedback FOR EACH ROW EXECUTE FUNCTION workspace.feedback_guard();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.assist_feedback FOR EACH ROW EXECUTE FUNCTION events.append_only();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workspace_person', 'workspace_preference', 'workspace_settings', 'case_review', 'assist_feedback'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END
$$;
-- names are seen by those who work with cases, written by their owners
CREATE POLICY names ON app.workspace_person TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT support.may_read()))
  WITH CHECK (tenant_id = app.current_tenant() AND principal_id = app.current_principal());
CREATE POLICY own ON app.workspace_preference TO mr_app
  USING (tenant_id = app.current_tenant() AND principal_id = app.current_principal())
  WITH CHECK (tenant_id = app.current_tenant() AND principal_id = app.current_principal());
CREATE POLICY settings ON app.workspace_settings TO mr_app
  USING (tenant_id = app.current_tenant() AND (SELECT support.may_read())) WITH CHECK (tenant_id = app.current_tenant());
-- a review is seen by its writer, and by the person reviewed once shared; nobody else, whatever their rank
CREATE POLICY parties ON app.case_review TO mr_app
  USING (tenant_id = app.current_tenant()
         AND (reviewer = app.current_principal() OR (reviewed = app.current_principal() AND state <> 'draft')))
  WITH CHECK (tenant_id = app.current_tenant()
         AND EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = app.current_tenant() AND c.id = case_id));
CREATE POLICY case_visible ON app.assist_feedback TO mr_app
  USING (tenant_id = app.current_tenant()
         AND EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = app.current_tenant() AND c.id = case_id))
  WITH CHECK (tenant_id = app.current_tenant()
         AND EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = app.current_tenant() AND c.id = case_id));

RESET ROLE;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA workspace TO mr_app;
GRANT SELECT, INSERT, UPDATE (display_name) ON app.workspace_person TO mr_app;
GRANT SELECT, INSERT, UPDATE (muted, refresh_seconds, saved_views) ON app.workspace_preference TO mr_app;
GRANT SELECT, INSERT, UPDATE (assist_enabled, stale_hours, unassigned_alert, approval_age_hours) ON app.workspace_settings TO mr_app;
GRANT SELECT, INSERT, UPDATE (accuracy, process, tone, coaching, state, response) ON app.case_review TO mr_app;
GRANT SELECT, INSERT ON app.assist_feedback TO mr_app;

INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
 ('workspace.review', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
   '{case_id,reviewed,reviewer,state}', '{coaching,response}'),
 ('workspace.feedback', 'ai', 'human_assertion', '{id}', NULL, NULL, 'at', '{case_id,subject_kind,subject_id,verdict,by}', '{reason}'),
 ('workspace.settings', 'governance', 'human_assertion', '{version}', NULL, NULL, NULL,
   '{assist_enabled,stale_hours,unassigned_alert,approval_age_hours,version}', '{}');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON app.case_review FOR EACH ROW EXECUTE FUNCTION ledger.capture('workspace.review');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.assist_feedback FOR EACH ROW EXECUTE FUNCTION ledger.capture('workspace.feedback');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON app.workspace_settings FOR EACH ROW EXECUTE FUNCTION ledger.capture('workspace.settings');
UPDATE ledger.producer p SET source = t.tgrelid::regclass FROM pg_catalog.pg_trigger t
  WHERE p.source IS NULL AND t.tgfoid = 'ledger.capture()'::regprocedure
    AND t.tgargs = convert_to(p.code, 'UTF8') || '\x00'::bytea;

COMMIT;
