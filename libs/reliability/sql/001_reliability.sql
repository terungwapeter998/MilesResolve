-- migration: 001_reliability
-- domain: reliability
-- purpose: Phase 27. A hold that stops outward and destructive work after a restore, operational incidents with their
--   corrective actions, and the record of backups, restores and exercises. Platform-wide: no workspace's data is here.
-- compatibility: expand
-- recovery: forward-only: release the hold; set ledger.producer.enabled to false to stop capture
-- tenant-impact: high
-- security-review: not yet reviewed. A hold stops sending for every workspace; only a superuser places one.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires every earlier migration. Applied as a superuser. One transaction.

BEGIN;

CREATE TABLE platform.recovery_hold (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reason       text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  placed_at    timestamptz NOT NULL DEFAULT now(),
  released_by  uuid,
  released_at  timestamptz,
  release_note text        CHECK (length(btrim(release_note)) BETWEEN 20 AND 1000)
);

CREATE TABLE platform.ops_incident (
  id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  severity    text        NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  capability  text        NOT NULL CHECK (capability ~ '^[a-z_]{2,40}$'),
  title       text        NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 200),
  state       text        NOT NULL DEFAULT 'detected' CHECK (state IN ('detected', 'triaged', 'mitigating', 'recovered', 'verified', 'closed')),
  detected_at timestamptz NOT NULL,
  operator    uuid        NOT NULL,
  state_by    uuid,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz
);
CREATE TABLE platform.ops_incident_entry (
  seq         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id uuid        NOT NULL REFERENCES platform.ops_incident (id),
  kind        text        NOT NULL CHECK (kind IN ('timeline', 'impact', 'detection', 'root_cause', 'contributing', 'failed_control',
                            'recovery', 'data_integrity', 'security_privacy', 'customer_impact', 'communication', 'review')),
  note        text        NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 2000),
  operator    uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform.ops_action (
  id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  incident_id uuid        NOT NULL REFERENCES platform.ops_incident (id),
  description text        NOT NULL CHECK (length(btrim(description)) BETWEEN 10 AND 500),
  owner       text        NOT NULL CHECK (length(btrim(owner)) BETWEEN 2 AND 100),
  due_on      date        NOT NULL,
  evidence    text        CHECK (length(btrim(evidence)) BETWEEN 20 AND 1000),
  done_at     timestamptz,
  operator    uuid        NOT NULL,
  done_by     uuid
);
CREATE INDEX ops_action_by_incident ON platform.ops_action (incident_id);

-- What was actually done and how it went. A backup or restore that is not here is not evidenced.
CREATE TABLE platform.recovery_exercise (
  id               uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kind             text        NOT NULL CHECK (kind IN ('backup', 'restore_drill', 'restore', 'chaos', 'load')),
  result           text        NOT NULL CHECK (result IN ('passed', 'failed')),
  started_at       timestamptz NOT NULL,
  finished_at      timestamptz NOT NULL CHECK (finished_at >= started_at),
  restore_point_at timestamptz,
  reference        text        NOT NULL CHECK (length(btrim(reference)) BETWEEN 5 AND 300),
  operator         uuid,       -- none only for a backup recorded by the scheduled job itself
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (operator IS NOT NULL OR kind = 'backup')
);

REVOKE ALL ON platform.recovery_hold, platform.ops_incident, platform.ops_incident_entry, platform.ops_action,
  platform.recovery_exercise FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO mr_app, mr_maintenance, mr_platform;
GRANT SELECT ON platform.recovery_hold TO mr_app, mr_maintenance, mr_platform;
GRANT UPDATE (released_by, released_at, release_note) ON platform.recovery_hold TO mr_platform;
GRANT SELECT, INSERT ON platform.ops_incident, platform.ops_incident_entry, platform.ops_action, platform.recovery_exercise TO mr_platform;
GRANT UPDATE (state, state_by) ON platform.ops_incident TO mr_platform;
GRANT UPDATE (evidence, done_by) ON platform.ops_action TO mr_platform;
GRANT SELECT ON platform.ops_incident, platform.recovery_exercise TO mr_maintenance;

CREATE FUNCTION platform.recovery_hold_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.released_at IS NOT NULL OR NEW.reason <> OLD.reason OR NEW.placed_at <> OLD.placed_at THEN
    RAISE EXCEPTION 'recovery hold: released once, never changed or removed' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.released_by);
  IF NEW.release_note IS NULL THEN
    RAISE EXCEPTION 'recovery hold: say what was reconciled' USING ERRCODE = '22023';
  END IF;
  NEW.released_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON platform.recovery_hold FOR EACH ROW EXECUTE FUNCTION platform.recovery_hold_guard();

CREATE FUNCTION platform.ops_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('ops_incident_entry', 'recovery_exercise')) THEN
    RAISE EXCEPTION 'operations: never removed or rewritten' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- the scheduled backup job writes as the database superuser and has no operator to name
    IF NOT (TG_TABLE_NAME = 'recovery_exercise' AND NEW.operator IS NULL
            AND (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = session_user)) THEN
      PERFORM events.authenticate_operator(NEW.operator);
    END IF;
    IF TG_TABLE_NAME = 'ops_incident' THEN
      NEW.state := 'detected';
      NEW.opened_at := now();
      NEW.closed_at := NULL;
    ELSIF TG_TABLE_NAME = 'ops_incident_entry' THEN
      NEW.at := now();
    ELSIF TG_TABLE_NAME = 'ops_action' THEN
      NEW.evidence := NULL;
      NEW.done_at := NULL;
    ELSE
      NEW.recorded_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'ops_action' THEN
    IF OLD.done_at IS NOT NULL OR NEW.evidence IS NULL THEN
      RAISE EXCEPTION 'corrective action: closed once, with evidence' USING ERRCODE = '55000';
    END IF;
    PERFORM events.authenticate_operator(NEW.done_by);
    NEW.done_at := now();
    RETURN NEW;
  END IF;
  PERFORM events.authenticate_operator(NEW.state_by);
  IF OLD.state = 'closed' THEN
    RAISE EXCEPTION 'incident: closed; open another' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'closed' THEN
    -- a serious incident is not closed on the word that it was fixed
    IF OLD.severity IN ('critical', 'high') AND (
         (SELECT count(DISTINCT e.kind) FROM platform.ops_incident_entry e
            WHERE e.incident_id = OLD.id AND e.kind IN ('root_cause', 'data_integrity', 'review')) < 3
         OR EXISTS (SELECT 1 FROM platform.ops_action a WHERE a.incident_id = OLD.id AND a.done_at IS NULL)) THEN
      RAISE EXCEPTION 'incident: needs a root cause, a data integrity assessment, a review and no open actions' USING ERRCODE = '55000';
    END IF;
    NEW.closed_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.ops_incident FOR EACH ROW EXECUTE FUNCTION platform.ops_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.ops_incident_entry FOR EACH ROW EXECUTE FUNCTION platform.ops_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.ops_action FOR EACH ROW EXECUTE FUNCTION platform.ops_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.recovery_exercise FOR EACH ROW EXECUTE FUNCTION platform.ops_guard();

-- ---- evidence (Phase 19) ---------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('reliability.hold', 'security', 'system_record', '{id}', NULL, NULL, NULL, '{placed_at,released_by,released_at}', '{reason,release_note}'),
  ('reliability.incident', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL, '{severity,capability,state,state_by,detected_at,operator}', '{title}'),
  ('reliability.entry', 'governance', 'human_assertion', '{seq}', NULL, NULL, 'at', '{incident_id,kind,operator}', '{note}'),
  ('reliability.action', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL, '{incident_id,due_on,done_at,done_by,operator}', '{description,evidence}'),
  ('reliability.exercise', 'governance', 'human_assertion', '{id}', NULL, NULL, 'recorded_at',
    '{kind,result,started_at,finished_at,restore_point_at,operator}', '{reference}');

DO $$
DECLARE x record;
BEGIN
  FOR x IN SELECT * FROM (VALUES ('platform.recovery_hold', 'hold'), ('platform.ops_incident', 'incident'),
    ('platform.ops_incident_entry', 'entry'), ('platform.ops_action', 'action'), ('platform.recovery_exercise', 'exercise')) AS v (tbl, name) LOOP
    EXECUTE format('CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION ledger.capture(%L)',
      x.tbl, 'reliability.' || x.name);
    UPDATE ledger.producer SET source = x.tbl::regclass WHERE code = 'reliability.' || x.name;
  END LOOP;
END
$$;

COMMIT;
