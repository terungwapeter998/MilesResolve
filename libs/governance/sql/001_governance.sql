-- migration: 001_governance
-- domain: governance
-- purpose: Phase 26. Governed registers, legal holds over what existing erasure and retention may remove, consent and
--   processing restrictions, privacy requests, incidents, control evidence, access reviews, and enforcement of approved AI
--   providers and connectors. Nothing is restricted and nothing is removed until a person decides so.
-- compatibility: expand
-- recovery: forward-only: release holds, lift restrictions and turn enforcement off; triggers can be dropped
-- tenant-impact: high
-- security-review: not yet reviewed. Replaces app.purge_expired_content, identity_resolution.expired and retention.held.
-- dynamic-sql-reviewed: policies and triggers for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires every earlier migration. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('privacy.read',    'See governance registers, privacy requests, holds and incidents', false),
  ('privacy.manage',  'Record and change governance entries and handle privacy requests', true),
  ('privacy.approve', 'Approve what another person prepared: registers, holds, requests, notifications', true),
  ('privacy.export',  'Take a person''s data or an evidence package out of the platform', true);
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'privacy.%';

GRANT REFERENCES ON app.customer_entity TO mr_owner;

SET ROLE mr_owner;

CREATE TABLE app.governance_setting (
  tenant_id                 uuid    PRIMARY KEY REFERENCES platform.tenant (id),
  require_approved_supplier boolean NOT NULL DEFAULT false, -- AI calls and connector activation need an approved supplier record
  allowed_regions           text[]  NOT NULL DEFAULT '{}',  -- empty: no restriction
  changed_by                uuid    NOT NULL,
  changed_at                timestamptz NOT NULL DEFAULT now()
);

-- One row per version of an entry in a register. The meaning of body is checked by the application for each register.
CREATE TABLE app.governance_record (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  register    text        NOT NULL CHECK (register IN ('purpose', 'activity', 'supplier', 'transfer', 'assessment',
                          'retention_policy', 'obligation', 'control')),
  key         text        NOT NULL CHECK (key ~ '^[a-z0-9_.-]{2,60}$'),
  version     integer     NOT NULL DEFAULT 1,
  body        jsonb       NOT NULL CHECK (jsonb_typeof(body) = 'object' AND octet_length(body::text) <= 20000),
  state       text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'submitted', 'approved', 'suspended', 'retired')),
  review_due  date,
  reason      text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  created_by  uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, register, key, version)
);
CREATE UNIQUE INDEX governance_record_in_force ON app.governance_record (tenant_id, register, key) WHERE state = 'approved';

-- A hold over a workspace, a customer or one message. It stops erasure and expiry until a second person releases it.
CREATE TABLE app.governance_hold (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  scope        text        NOT NULL CHECK (scope IN ('workspace', 'customer', 'message')),
  subject_id   uuid,
  matter       text        NOT NULL CHECK (length(btrim(matter)) BETWEEN 3 AND 200),
  authority    text        NOT NULL CHECK (length(btrim(authority)) BETWEEN 3 AND 200),
  reason       text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 20 AND 1000),
  review_due   date        NOT NULL,
  placed_by    uuid        NOT NULL,
  placed_at    timestamptz NOT NULL DEFAULT now(),
  released_by  uuid,
  released_at  timestamptz,
  release_reason text      CHECK (length(btrim(release_reason)) BETWEEN 20 AND 1000),
  release_asked_by uuid,
  PRIMARY KEY (tenant_id, id),
  CHECK ((scope = 'workspace') = (subject_id IS NULL))
);
CREATE INDEX governance_hold_active ON app.governance_hold (tenant_id, scope, subject_id) WHERE released_at IS NULL;

-- Consent and restrictions. Both are histories: the newest row for a customer and purpose is what holds.
CREATE TABLE app.consent_record (
  tenant_id       uuid        NOT NULL,
  seq             bigint      GENERATED ALWAYS AS IDENTITY,
  customer_id     uuid        NOT NULL,
  purpose         text        NOT NULL CHECK (purpose ~ '^[a-z0-9_.-]{2,60}$'),
  status          text        NOT NULL CHECK (status IN ('given', 'withdrawn')),
  wording_version text        NOT NULL CHECK (length(wording_version) BETWEEN 1 AND 40),
  collected_via   text        NOT NULL CHECK (length(btrim(collected_via)) BETWEEN 2 AND 60),
  jurisdiction    text        NOT NULL CHECK (length(jurisdiction) BETWEEN 2 AND 10),
  evidence        text        NOT NULL CHECK (length(btrim(evidence)) BETWEEN 10 AND 500),
  expires_on      date,
  recorded_by     uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);
CREATE TABLE app.processing_restriction (
  tenant_id   uuid        NOT NULL,
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  customer_id uuid        NOT NULL,
  processing  text        NOT NULL CHECK (processing IN ('ai_processing', 'reply_send')),
  restricted  boolean     NOT NULL,
  basis       text        NOT NULL CHECK (length(btrim(basis)) BETWEEN 10 AND 500),
  recorded_by uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);

CREATE TABLE app.privacy_request (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind          text        NOT NULL CHECK (kind IN ('access', 'rectification', 'erasure', 'restriction', 'objection',
                            'portability', 'consent_withdrawal', 'information')),
  customer_id   uuid,
  received_via  text        NOT NULL CHECK (length(btrim(received_via)) BETWEEN 2 AND 60),
  requester     text        NOT NULL CHECK (requester IN ('subject', 'representative')),
  jurisdiction  text        NOT NULL CHECK (length(jurisdiction) BETWEEN 2 AND 10),
  due_on        date        NOT NULL, -- entered by a person: no statutory period is assumed here
  due_basis     text        NOT NULL CHECK (length(btrim(due_basis)) BETWEEN 10 AND 300),
  state         text        NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'verified', 'in_review', 'approved',
                            'rejected', 'executing', 'closed', 'partially_fulfilled', 'withdrawn')),
  verification  text        CHECK (length(btrim(verification)) BETWEEN 10 AND 500), -- how identity and authority were checked
  verified_by   uuid,
  decision_note text        CHECK (length(btrim(decision_note)) BETWEEN 10 AND 1000),
  approved_by   uuid,
  created_by    uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);

-- One thing to be done in one system. "verified" means this platform checked it; "attested" means a person says so.
CREATE TABLE app.privacy_step (
  tenant_id  uuid        NOT NULL,
  request_id uuid        NOT NULL,
  system     text        NOT NULL CHECK (system ~ '^[a-z_]{2,40}$'),
  status     text        NOT NULL CHECK (status IN ('pending', 'verified', 'attested', 'blocked_hold', 'awaiting_external',
                         'not_applicable')),
  evidence   text        CHECK (length(evidence) <= 500),
  found      integer,
  updated_by uuid        NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, request_id, system),
  FOREIGN KEY (tenant_id, request_id) REFERENCES app.privacy_request (tenant_id, id)
);

CREATE TABLE app.governance_incident (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  class         text        NOT NULL CHECK (class IN ('security_event', 'suspected_privacy', 'confirmed_breach',
                            'tenant_isolation', 'ai_disclosure', 'retention_failure', 'supplier', 'availability')),
  severity      text        NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title         text        NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 200),
  state         text        NOT NULL DEFAULT 'detected' CHECK (state IN ('detected', 'triaged', 'investigating', 'contained',
                            'remediating', 'recovered', 'closed')),
  discovered_at timestamptz NOT NULL,
  notify_by     timestamptz, -- set by a person after legal review
  created_by    uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
-- Never edited: a correction is a new entry naming the one it corrects.
CREATE TABLE app.governance_incident_entry (
  tenant_id   uuid        NOT NULL,
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  incident_id uuid        NOT NULL,
  kind        text        NOT NULL CHECK (kind IN ('fact', 'assessment', 'containment', 'notification_proposed',
                          'notification_approved', 'notification_declined', 'remediation', 'lesson', 'state')),
  confirmed   boolean     NOT NULL DEFAULT false, -- suspected until someone says otherwise
  note        text        NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 4000),
  corrects    bigint,
  by          uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, incident_id) REFERENCES app.governance_incident (tenant_id, id)
);

CREATE TABLE app.control_evidence (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  control_key  text        NOT NULL,
  period_start date        NOT NULL,
  period_end   date        NOT NULL CHECK (period_end >= period_start),
  result       text        NOT NULL CHECK (result IN ('passed', 'failed')),
  source       text        NOT NULL CHECK (length(btrim(source)) BETWEEN 5 AND 300),
  sha256       text        CHECK (sha256 ~ '^[0-9a-f]{64}$'), -- of the artifact held outside, where there is one
  note         text        NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 2000),
  collected_by uuid        NOT NULL,
  collected_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.access_review (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  opened_by   uuid        NOT NULL,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
-- What was granted when the review opened. A decision to revoke is carried out on the access screens, which stay in charge.
CREATE TABLE app.access_review_item (
  tenant_id     uuid        NOT NULL,
  review_id     uuid        NOT NULL,
  assignment_id uuid        NOT NULL,
  principal_id  uuid        NOT NULL,
  role          text        NOT NULL,
  decision      text        CHECK (decision IN ('keep', 'revoke')),
  decided_by    uuid,
  decided_at    timestamptz,
  PRIMARY KEY (tenant_id, review_id, assignment_id),
  FOREIGN KEY (tenant_id, review_id) REFERENCES app.access_review (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['governance_setting', 'governance_record', 'governance_hold', 'consent_record',
                           'processing_restriction', 'privacy_request', 'privacy_step', 'governance_incident',
                           'governance_incident_entry', 'control_evidence', 'access_review', 'access_review_item'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT ON app.%I TO mr_app', t);
  END LOOP;
  -- registers, incidents and the like are read only with the permission; the system reads them to enforce
  FOREACH t IN ARRAY ARRAY['governance_record', 'privacy_request', 'privacy_step', 'governance_incident',
                           'governance_incident_entry', 'control_evidence', 'access_review', 'access_review_item'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), ''privacy.read'')))
      WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
  -- holds, consent, restrictions and settings decide what others may do, whoever is looking: visible to the workspace
  FOREACH t IN ARRAY ARRAY['governance_setting', 'governance_hold', 'consent_record', 'processing_restriction'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
GRANT UPDATE ON app.governance_setting, app.governance_record, app.governance_hold, app.privacy_request, app.privacy_step,
  app.governance_incident, app.control_evidence, app.access_review_item TO mr_app;

-- whoever causes a model call or activates a connector must be able to see the approvals that allow it
CREATE POLICY in_force ON app.governance_record FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND register = 'supplier' AND state = 'approved');

-- removal by the sweeps, and erasure by the operator, must see holds
CREATE POLICY enforcement ON app.governance_hold FOR SELECT TO mr_maintenance, mr_platform USING (true);
GRANT SELECT ON app.governance_hold TO mr_maintenance, mr_platform;
CREATE POLICY figures ON app.privacy_request FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY figures ON app.governance_incident FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY figures ON app.governance_record FOR SELECT TO mr_maintenance USING (true);
GRANT SELECT (tenant_id, state, due_on) ON app.privacy_request TO mr_maintenance;
GRANT SELECT (tenant_id, state, notify_by) ON app.governance_incident TO mr_maintenance;
GRANT SELECT (tenant_id, state, review_due) ON app.governance_record TO mr_maintenance;
GRANT SELECT (tenant_id, released_at, review_due) ON app.governance_hold TO mr_maintenance;

-- ---- guards ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.governance_person(p_permission text) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid := app.current_principal();
BEGIN
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: done by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require(p_permission);
  RETURN who;
END
$$;

-- Rows that are histories: written once by a person with the permission, never edited or removed.
CREATE FUNCTION app.governance_append() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'governance: never edited or removed' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_TABLE_NAME = 'governance_incident_entry' THEN
    IF NEW.kind IN ('notification_approved', 'notification_declined') THEN
      PERFORM app.require('privacy.approve');
      IF EXISTS (SELECT 1 FROM app.governance_incident_entry e WHERE e.tenant_id = NEW.tenant_id AND e.incident_id = NEW.incident_id
                 AND e.kind = 'notification_proposed' AND e.by = who)
         OR NOT EXISTS (SELECT 1 FROM app.governance_incident_entry e WHERE e.tenant_id = NEW.tenant_id
                        AND e.incident_id = NEW.incident_id AND e.kind = 'notification_proposed') THEN
        RAISE EXCEPTION 'authorization denied: a notification is decided by someone other than who proposed it' USING ERRCODE = '42501';
      END IF;
    END IF;
    NEW.by := who;
  ELSE
    NEW.recorded_by := who;
  END IF;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.consent_record FOR EACH ROW EXECUTE FUNCTION app.governance_append();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.processing_restriction FOR EACH ROW EXECUTE FUNCTION app.governance_append();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.governance_incident_entry FOR EACH ROW EXECUTE FUNCTION app.governance_append();

CREATE FUNCTION app.governance_setting_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'governance: a setting is changed, not removed' USING ERRCODE = '55000';
  END IF;
  NEW.changed_by := app.governance_person('privacy.approve');
  NEW.changed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.governance_setting FOR EACH ROW EXECUTE FUNCTION app.governance_setting_guard();

CREATE FUNCTION app.governance_record_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'governance: retire it instead' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'draft';
    NEW.created_by := who;
    NEW.created_at := now();
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.version := 1 + coalesce((SELECT max(r.version) FROM app.governance_record r
      WHERE r.tenant_id = NEW.tenant_id AND r.register = NEW.register AND r.key = NEW.key), 0);
    RETURN NEW;
  END IF;
  -- what was written is what is approved; a change is a new version
  IF to_jsonb(NEW) - ARRAY['state', 'approved_by', 'approved_at']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['state', 'approved_by', 'approved_at'] THEN
    RAISE EXCEPTION 'governance: record a new version instead of editing' USING ERRCODE = '55000';
  END IF;
  IF NOT ((OLD.state = 'draft' AND NEW.state IN ('submitted', 'retired'))
       OR (OLD.state = 'submitted' AND NEW.state IN ('approved', 'retired'))
       OR (OLD.state = 'approved' AND NEW.state IN ('suspended', 'retired'))
       OR (OLD.state = 'suspended' AND NEW.state IN ('approved', 'retired'))) THEN
    RAISE EXCEPTION 'governance: not a step it can take' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'approved' THEN
    PERFORM app.require('privacy.approve');
    IF who = OLD.created_by THEN
      RAISE EXCEPTION 'authorization denied: someone else approves it' USING ERRCODE = '42501';
    END IF;
    NEW.approved_by := who;
    NEW.approved_at := now();
    UPDATE app.governance_record r SET state = 'retired' WHERE r.tenant_id = NEW.tenant_id AND r.register = NEW.register
      AND r.key = NEW.key AND r.state IN ('approved', 'suspended') AND r.id <> NEW.id;
  ELSE
    NEW.approved_by := OLD.approved_by;
    NEW.approved_at := OLD.approved_at;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.governance_record FOR EACH ROW EXECUTE FUNCTION app.governance_record_guard();

CREATE FUNCTION app.governance_hold_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'hold: rows are never removed' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_OP = 'INSERT' THEN -- in force at once: preserving is the safe direction
    NEW.placed_by := who;
    NEW.placed_at := now();
    NEW.released_at := NULL;
    NEW.released_by := NULL;
    NEW.release_asked_by := NULL;
    NEW.release_reason := NULL;
    RETURN NEW;
  END IF;
  IF OLD.released_at IS NOT NULL OR to_jsonb(NEW) - ARRAY['released_at', 'released_by', 'release_reason', 'release_asked_by', 'review_due']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['released_at', 'released_by', 'release_reason', 'release_asked_by', 'review_due'] THEN
    RAISE EXCEPTION 'hold: only its review date or release may change' USING ERRCODE = '55000';
  END IF;
  IF NEW.released_at IS NOT NULL THEN
    PERFORM app.require('privacy.approve');
    IF OLD.release_asked_by IS NULL OR who = OLD.release_asked_by THEN
      RAISE EXCEPTION 'authorization denied: release is asked by one person and approved by another' USING ERRCODE = '42501';
    END IF;
    NEW.released_by := who;
    NEW.released_at := now();
    NEW.release_asked_by := OLD.release_asked_by;
    NEW.release_reason := OLD.release_reason;
  ELSIF NEW.release_reason IS DISTINCT FROM OLD.release_reason THEN
    NEW.release_asked_by := who;
  ELSE
    NEW.release_asked_by := OLD.release_asked_by;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.governance_hold FOR EACH ROW EXECUTE FUNCTION app.governance_hold_guard();

CREATE FUNCTION app.privacy_request_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'privacy request: never removed' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'received';
    NEW.created_by := who;
    NEW.created_at := now();
    NEW.verification := NULL;
    NEW.verified_by := NULL;
    NEW.approved_by := NULL;
    NEW.closed_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.kind <> OLD.kind OR NEW.tenant_id <> OLD.tenant_id OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (OLD.customer_id IS NOT NULL AND NEW.customer_id IS DISTINCT FROM OLD.customer_id)
     OR (OLD.state <> 'received' AND NEW.customer_id IS DISTINCT FROM OLD.customer_id) THEN
    RAISE EXCEPTION 'privacy request: who and what it is about does not change after verification' USING ERRCODE = '55000';
  END IF;
  IF NOT ((OLD.state = 'received' AND NEW.state IN ('received', 'verified', 'rejected', 'withdrawn'))
       OR (OLD.state = 'verified' AND NEW.state IN ('in_review', 'withdrawn'))
       OR (OLD.state = 'in_review' AND NEW.state IN ('approved', 'rejected', 'withdrawn'))
       OR (OLD.state = 'approved' AND NEW.state IN ('executing', 'withdrawn'))
       OR (OLD.state IN ('executing', 'partially_fulfilled') AND NEW.state IN ('closed', 'partially_fulfilled'))) THEN
    RAISE EXCEPTION 'privacy request: not a step it can take' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'verified' AND OLD.state = 'received' THEN
    IF NEW.customer_id IS NULL OR NEW.verification IS NULL THEN
      RAISE EXCEPTION 'privacy request: say whose data it is and how that was checked' USING ERRCODE = '22023';
    END IF;
    NEW.verified_by := who;
  ELSE
    NEW.verification := OLD.verification;
    NEW.verified_by := OLD.verified_by;
  END IF;
  IF NEW.state = 'approved' THEN
    PERFORM app.require('privacy.approve');
    IF who = OLD.created_by OR who = OLD.verified_by THEN
      RAISE EXCEPTION 'authorization denied: approval is by someone who neither took nor verified it' USING ERRCODE = '42501';
    END IF;
    NEW.approved_by := who;
  ELSE
    NEW.approved_by := OLD.approved_by;
  END IF;
  IF NEW.state = 'rejected' AND NEW.decision_note IS NULL THEN
    RAISE EXCEPTION 'privacy request: say why' USING ERRCODE = '22023';
  END IF;
  -- not finished while anything is outstanding
  IF NEW.state = 'closed' AND (NOT EXISTS (SELECT 1 FROM app.privacy_step s WHERE s.tenant_id = NEW.tenant_id AND s.request_id = NEW.id)
       OR EXISTS (SELECT 1 FROM app.privacy_step s WHERE s.tenant_id = NEW.tenant_id AND s.request_id = NEW.id
                  AND s.status NOT IN ('verified', 'attested', 'not_applicable'))) THEN
    RAISE EXCEPTION 'privacy request: steps are still outstanding' USING ERRCODE = '55000';
  END IF;
  NEW.closed_at := CASE WHEN NEW.state IN ('closed', 'rejected', 'withdrawn') THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.privacy_request FOR EACH ROW EXECUTE FUNCTION app.privacy_request_guard();

CREATE FUNCTION app.privacy_step_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'privacy request: steps are kept' USING ERRCODE = '55000';
  END IF;
  NEW.updated_by := app.governance_person('privacy.manage');
  NEW.updated_at := now();
  IF NOT EXISTS (SELECT 1 FROM app.privacy_request r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.request_id
                 AND r.state IN ('approved', 'executing', 'partially_fulfilled')) THEN
    RAISE EXCEPTION 'privacy request: nothing is carried out before approval or after closing' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'attested' AND length(btrim(coalesce(NEW.evidence, ''))) < 20 THEN
    RAISE EXCEPTION 'privacy request: an attestation says what was done and where that can be checked' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.privacy_step FOR EACH ROW EXECUTE FUNCTION app.privacy_step_guard();

CREATE FUNCTION app.governance_incident_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'incident: never removed' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_OP = 'INSERT' THEN
    IF NEW.class = 'confirmed_breach' THEN -- reached only from an assessment
      RAISE EXCEPTION 'incident: record it as suspected, assess it, then confirm' USING ERRCODE = '55000';
    END IF;
    NEW.state := 'detected';
    NEW.created_by := who;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.discovered_at <> OLD.discovered_at OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'incident: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'closed' THEN
    RAISE EXCEPTION 'incident: closed; record a new one' USING ERRCODE = '55000';
  END IF;
  -- calling it a breach, or ceasing to, rests on a written assessment
  IF (NEW.class = 'confirmed_breach') <> (OLD.class = 'confirmed_breach') OR NEW.state = 'closed' THEN
    PERFORM app.require('privacy.approve');
    IF NOT EXISTS (SELECT 1 FROM app.governance_incident_entry e WHERE e.tenant_id = NEW.tenant_id AND e.incident_id = NEW.id
                   AND e.kind = 'assessment') THEN
      RAISE EXCEPTION 'incident: record an assessment first' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.governance_incident FOR EACH ROW EXECUTE FUNCTION app.governance_incident_guard();

CREATE FUNCTION app.control_evidence_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'evidence: never removed' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.collected_by := who;
    NEW.collected_at := now();
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    RETURN NEW;
  END IF;
  PERFORM app.require('privacy.approve');
  IF OLD.reviewed_by IS NOT NULL OR who = OLD.collected_by
     OR to_jsonb(NEW) - 'reviewed_by' - 'reviewed_at' IS DISTINCT FROM to_jsonb(OLD) - 'reviewed_by' - 'reviewed_at' THEN
    RAISE EXCEPTION 'authorization denied: evidence is reviewed once, by someone else, and not changed' USING ERRCODE = '42501';
  END IF;
  NEW.reviewed_by := who;
  NEW.reviewed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.control_evidence FOR EACH ROW EXECUTE FUNCTION app.control_evidence_guard();

CREATE FUNCTION app.access_review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'access review: kept' USING ERRCODE = '55000';
  END IF;
  who := app.governance_person('privacy.approve');
  IF TG_TABLE_NAME = 'access_review' THEN
    NEW.opened_by := who;
    NEW.opened_at := now();
  ELSIF TG_OP = 'INSERT' THEN
    NEW.decision := NULL;
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
  ELSE
    IF OLD.decision IS NOT NULL OR who = OLD.principal_id
       OR to_jsonb(NEW) - 'decision' - 'decided_by' - 'decided_at' IS DISTINCT FROM to_jsonb(OLD) - 'decision' - 'decided_by' - 'decided_at' THEN
      RAISE EXCEPTION 'authorization denied: decided once, and never one''s own access' USING ERRCODE = '42501';
    END IF;
    NEW.decided_by := who;
    NEW.decided_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.access_review FOR EACH ROW EXECUTE FUNCTION app.access_review_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.access_review_item FOR EACH ROW EXECUTE FUNCTION app.access_review_guard();

-- What follows touches functions and tables of earlier migrations, whatever role owns them: replacing keeps their owners.
RESET ROLE;

-- ---- enforcement: holds ----------------------------------------------------------------------------------------------------
-- a person's records, counting those merged into or alongside them: a hold or restriction follows the merge
CREATE FUNCTION app.governance_family(p_tenant uuid, p_customer uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT p_customer
  UNION
  SELECT c.id FROM app.customer_entity c WHERE c.tenant_id = p_tenant AND coalesce(c.merged_into, c.id) = coalesce(
    (SELECT r.merged_into FROM app.customer_entity r WHERE r.tenant_id = p_tenant AND r.id = p_customer), p_customer)
$$;
GRANT EXECUTE ON FUNCTION app.governance_family(uuid, uuid) TO mr_app, mr_maintenance, mr_platform;

CREATE FUNCTION app.governance_held(p_tenant uuid, p_receipt uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.governance_hold h WHERE h.tenant_id = p_tenant AND h.released_at IS NULL
    AND (h.scope = 'workspace'
      OR (h.scope = 'message' AND h.subject_id = p_receipt)
      OR (h.scope = 'customer' AND h.subject_id IN (SELECT f FROM app.interaction_customer x,
            LATERAL app.governance_family(p_tenant, x.customer_id) f WHERE x.tenant_id = p_tenant AND x.receipt_id = p_receipt))))
$$;
CREATE FUNCTION app.governance_customer_held(p_tenant uuid, p_customer uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.governance_hold h WHERE h.tenant_id = p_tenant AND h.released_at IS NULL
    AND (h.scope = 'workspace' OR (h.scope = 'customer' AND h.subject_id IN (SELECT app.governance_family(p_tenant, p_customer)))))
$$;
GRANT EXECUTE ON FUNCTION app.governance_held(uuid, uuid), app.governance_customer_held(uuid, uuid)
  TO mr_app, mr_maintenance, mr_platform;

-- an erasure asked for is refused outright; expiry skips held rows instead of failing a whole batch
CREATE FUNCTION app.held_refuses_erasure() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF (TG_TABLE_NAME = 'content_erasure' AND app.governance_held(NEW.tenant_id, (to_jsonb(NEW) ->> 'receipt_id')::uuid))
     OR (TG_TABLE_NAME = 'customer_erasure' AND app.governance_customer_held(NEW.tenant_id, (to_jsonb(NEW) ->> 'customer_id')::uuid)) THEN
    RAISE EXCEPTION 'erasure: on legal hold' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER governance_hold BEFORE INSERT ON app.content_erasure FOR EACH ROW EXECUTE FUNCTION app.held_refuses_erasure();
CREATE TRIGGER governance_hold BEFORE INSERT ON app.customer_erasure FOR EACH ROW EXECUTE FUNCTION app.held_refuses_erasure();

-- model output derived from a held message stays too
CREATE FUNCTION app.held_keeps_derived() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user = 'mr_maintenance' AND app.governance_held(OLD.tenant_id, (to_jsonb(OLD) ->> 'receipt_id')::uuid) THEN
    RETURN NULL; -- leave the row as it is
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER governance_hold BEFORE UPDATE OF payload ON app.ai_proposal FOR EACH ROW WHEN (NEW.payload IS NULL)
  EXECUTE FUNCTION app.held_keeps_derived();
CREATE TRIGGER governance_hold BEFORE UPDATE OF result ON app.interpretation FOR EACH ROW WHEN (NEW.result IS NULL)
  EXECUTE FUNCTION app.held_keeps_derived();
CREATE TRIGGER governance_hold BEFORE UPDATE OF result ON app.interpretation_correction FOR EACH ROW WHEN (NEW.result IS NULL)
  EXECUTE FUNCTION app.held_keeps_derived();

-- retention 002, with governance holds excluded. Excluded in the selection, not by a trigger, so that held rows cannot fill
-- every batch and stop the purge for everyone else.
CREATE OR REPLACE FUNCTION retention.purge_derived(p_batch integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  old   timestamptz := retention.cutoff('ai_content');
  total integer := 0;
  n     integer;
BEGIN
  IF old IS NULL THEN
    RETURN 0;
  END IF;
  DELETE FROM app.ai_response_cache t WHERE (t.tenant_id, t.task, t.model, t.prompt_version, t.input_sha256) IN (
    SELECT x.tenant_id, x.task, x.model, x.prompt_version, x.input_sha256 FROM app.ai_response_cache x
    WHERE x.created_at < old
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
      AND NOT app.governance_held(x.tenant_id, x.receipt_id)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  DELETE FROM app.ai_summary t WHERE (t.tenant_id, t.task_id) IN (
    SELECT x.tenant_id, x.task_id FROM app.ai_summary x
    WHERE x.created_at < old
      AND NOT app.governance_held(x.tenant_id, NULL)
      AND NOT EXISTS (SELECT 1 FROM app.ai_summary_source s WHERE s.tenant_id = x.tenant_id AND s.task_id = x.task_id
                      AND (app.governance_held(s.tenant_id, s.receipt_id)
                        OR EXISTS (SELECT 1 FROM app.content_hold h
                                   WHERE h.tenant_id = s.tenant_id AND h.receipt_id = s.receipt_id AND h.released_at IS NULL)))
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  total := total + n;
  UPDATE app.operation_suggestion t SET payload = NULL WHERE (t.tenant_id, t.id) IN (
    SELECT x.tenant_id, x.id FROM app.operation_suggestion x
    WHERE x.payload IS NOT NULL AND x.created_at < old
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = x.tenant_id AND h.receipt_id = x.receipt_id AND h.released_at IS NULL)
      AND NOT app.governance_held(x.tenant_id, x.receipt_id)
    LIMIT p_batch);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN total + n;
END
$$;

-- chat replies and files are removed after 30 days by a plain update; a hold on the workspace or on any message of the chat
-- keeps them. Runs with the rights of the schema owner so that it can see every hold.
CREATE FUNCTION app.held_keeps_chat() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF app.governance_held(OLD.tenant_id, NULL) OR EXISTS (
       SELECT 1 FROM app.chat_message m WHERE m.tenant_id = OLD.tenant_id AND m.session_id = OLD.session_id
         AND (app.governance_held(m.tenant_id, m.receipt_id)
           OR EXISTS (SELECT 1 FROM app.content_hold h
                      WHERE h.tenant_id = m.tenant_id AND h.receipt_id = m.receipt_id AND h.released_at IS NULL))) THEN
    RETURN NULL; -- leave the row as it is
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.held_keeps_chat() FROM PUBLIC;
CREATE TRIGGER governance_hold BEFORE UPDATE OF body ON app.chat_reply FOR EACH ROW
  WHEN (current_user = 'mr_maintenance' AND NEW.body IS NULL) EXECUTE FUNCTION app.held_keeps_chat();
CREATE TRIGGER governance_hold BEFORE UPDATE OF body ON app.chat_attachment FOR EACH ROW
  WHEN (current_user = 'mr_maintenance' AND NEW.body IS NULL) EXECUTE FUNCTION app.held_keeps_chat();

-- a workspace hold also stops the purging of audit records and events
CREATE OR REPLACE FUNCTION retention.held(p_tenant uuid) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
BEGIN
  RETURN p_tenant IS NOT NULL AND (
    EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = p_tenant AND h.released_at IS NULL)
    OR EXISTS (SELECT 1 FROM app.governance_hold h WHERE h.tenant_id = p_tenant AND h.released_at IS NULL));
END
$$;

-- interaction 003, with governance holds excluded
CREATE OR REPLACE FUNCTION app.purge_expired_content(p_batch integer) RETURNS integer LANGUAGE sql
SET search_path = pg_catalog
AS $$
  WITH due AS (
    SELECT r.tenant_id, r.id,
           CASE WHEN r.received_at < now() - make_interval(days => c.retention_days) THEN 'expired' ELSE 'customer_erased' END AS cause
    FROM app.inbound_receipt r
    JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id
    WHERE r.has_body
      AND (r.received_at < now() - make_interval(days => c.retention_days)
           OR (r.tenant_id, r.id) IN (SELECT e.tenant_id, e.receipt_id FROM identity_resolution.receipts_of_erased_customers() e))
      AND NOT EXISTS (SELECT 1 FROM app.content_hold h WHERE h.tenant_id = r.tenant_id AND h.receipt_id = r.id AND h.released_at IS NULL)
      AND NOT app.governance_held(r.tenant_id, r.id)
    ORDER BY r.received_at LIMIT p_batch
    FOR UPDATE OF r SKIP LOCKED
  ), erased AS (
    UPDATE app.inbound_receipt r SET body = NULL FROM due d WHERE r.tenant_id = d.tenant_id AND r.id = d.id
    RETURNING r.tenant_id, r.id, d.cause
  ), logged AS (
    INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, db_user) SELECT tenant_id, id, cause, session_user FROM erased
    RETURNING 1
  )
  SELECT count(*)::integer FROM logged
$$;

-- a held customer is never "past its retention period"
CREATE FUNCTION identity_resolution.due_unheld(p_customer uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT NOT app.governance_customer_held(app.current_tenant(), p_customer) $$;
ALTER FUNCTION identity_resolution.expired(uuid) RENAME TO expired_by_age;
CREATE FUNCTION identity_resolution.expired(p_customer uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$ SELECT identity_resolution.expired_by_age(p_customer) AND identity_resolution.due_unheld(p_customer) $$;
GRANT EXECUTE ON FUNCTION identity_resolution.expired(uuid), identity_resolution.due_unheld(uuid) TO mr_app;

-- ---- enforcement: what may be sent to a model, and what may be connected -------------------------------------------------
CREATE FUNCTION app.supplier_approved(p_tenant uuid, p_field text, p_value text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app.governance_record r
    LEFT JOIN app.governance_setting s ON s.tenant_id = r.tenant_id
    WHERE r.tenant_id = p_tenant AND r.register = 'supplier' AND r.state = 'approved'
      AND (r.review_due IS NULL OR r.review_due >= current_date)
      AND coalesce(r.body -> p_field, '[]'::jsonb) ? p_value
      -- with regions restricted, an approval must say where it processes, and only there
      AND (coalesce(cardinality(s.allowed_regions), 0) = 0
           OR (jsonb_array_length(coalesce(r.body -> 'regions', '[]'::jsonb)) > 0
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(r.body -> 'regions') g WHERE g <> ALL (s.allowed_regions)))))
$$;
GRANT EXECUTE ON FUNCTION app.supplier_approved(uuid, text, text) TO mr_app;

-- raised with code 55000 and a short reason, which the AI runtime records as why the task was refused.
-- Runs as the caller: a definer function owned by mr_owner would be shown no rows by forced row security, and pass all.
-- Whether anyone whose words a task would use has restricted it: the message it is about, and every message a summary of
-- several draws on. Asked before a model is called and before a kept answer is given again.
CREATE FUNCTION app.ai_task_restricted(p_tenant uuid, p_task uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM (SELECT t.receipt_id FROM app.ai_task t WHERE t.tenant_id = p_tenant AND t.id = p_task
                                UNION SELECT s.receipt_id FROM app.ai_summary_source s WHERE s.tenant_id = p_tenant AND s.task_id = p_task) used
             JOIN app.interaction_customer x ON x.tenant_id = p_tenant AND x.receipt_id = used.receipt_id
             JOIN LATERAL (SELECT p.restricted FROM app.processing_restriction p WHERE p.tenant_id = p_tenant
                           AND p.customer_id IN (SELECT app.governance_family(p_tenant, x.customer_id))
                           AND p.processing = 'ai_processing' ORDER BY p.seq DESC LIMIT 1) latest ON true
             WHERE latest.restricted)
$$;

CREATE FUNCTION app.ai_disclosure_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF app.ai_task_restricted(NEW.tenant_id, NEW.task_id) THEN
    RAISE EXCEPTION 'processing_restricted' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM app.governance_setting s WHERE s.tenant_id = NEW.tenant_id AND s.require_approved_supplier)
     AND NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = NEW.model AND app.supplier_approved(NEW.tenant_id, 'aiProviders', m.provider)) THEN
    RAISE EXCEPTION 'provider_not_approved' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER disclosure BEFORE INSERT ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_disclosure_guard();

CREATE FUNCTION app.connector_supplier_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.state = 'active' AND (TG_OP = 'INSERT' OR OLD.state IS DISTINCT FROM 'active')
     AND EXISTS (SELECT 1 FROM app.governance_setting s WHERE s.tenant_id = NEW.tenant_id AND s.require_approved_supplier)
     AND NOT app.supplier_approved(NEW.tenant_id, 'connectors', NEW.connector) THEN
    RAISE EXCEPTION 'connector: no approved supplier record covers it' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER governance_supplier BEFORE INSERT OR UPDATE OF state ON app.integration_installation
  FOR EACH ROW EXECUTE FUNCTION app.connector_supplier_guard();

-- a restriction on sending is checked where withdrawal of contact is: at the moment an action is claimed
CREATE FUNCTION app.restriction_stops_reply() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying')
     AND EXISTS (SELECT 1 FROM app.reply_contact c
       JOIN app.interaction_customer x ON x.tenant_id = c.tenant_id AND x.receipt_id = c.receipt_id
       JOIN LATERAL (SELECT p.restricted FROM app.processing_restriction p WHERE p.tenant_id = c.tenant_id
                     AND p.customer_id IN (SELECT app.governance_family(c.tenant_id, x.customer_id))
                     AND p.processing = 'reply_send' ORDER BY p.seq DESC LIMIT 1) latest ON true
       WHERE c.tenant_id = NEW.tenant_id AND c.operation_id = NEW.id AND latest.restricted) THEN
    -- refused the way a withdrawal of contact is refused, so the worker records it instead of retrying an error
    NEW.state := CASE WHEN OLD.attempts = 0 THEN 'denied' ELSE 'unknown' END;
    NEW.outcome_code := CASE WHEN OLD.attempts = 0 THEN NULL ELSE 'retry_refused' END;
    NEW.refusals := NEW.refusals || 'processing_restricted';
    NEW.attempts := OLD.attempts;
    NEW.claimed_at := OLD.claimed_at;
    NEW.started_at := OLD.started_at;
    NEW.finished_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER restriction BEFORE UPDATE OF state ON app.operation FOR EACH ROW EXECUTE FUNCTION app.restriction_stops_reply();

-- What a person said about being contacted is about the person, not about one of their records: merging two records must not
-- lose a withdrawal. The latest statement for each channel, across every record merged into this one, is the one that holds.
CREATE OR REPLACE FUNCTION app.contact_withdrawn(p_customer uuid, p_channel text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT DISTINCT ON (p.channel) p.channel, p.status FROM app.contact_preference p
                   WHERE p.customer_id IN (SELECT app.governance_family(c.tenant_id, c.id) FROM app.customer_entity c WHERE c.id = p_customer)
                     AND p.channel IN (p_channel, 'any') ORDER BY p.channel, p.seq DESC) latest
    WHERE latest.status = 'withdrawn')
$$;

-- The other way a reply leaves (app.action, an approved draft) answers to the same three things as app.operation does:
-- withdrawn contact, a restriction on replying, and a person having taken the conversation over.
CREATE FUNCTION app.action_respects_contact() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  customer uuid;
  channel  text;
  handler  uuid;
  why      text[] := '{}';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NOT (NEW.state = 'executing' AND OLD.state = 'approved') THEN
      RETURN NEW;
    END IF;
  END IF;
  SELECT x.customer_id INTO customer FROM app.interaction_customer x WHERE x.tenant_id = NEW.tenant_id AND x.receipt_id = NEW.receipt_id;
  SELECT n.channel INTO channel FROM app.inbound_connection n WHERE n.tenant_id = NEW.tenant_id AND n.id = NEW.connection_id;
  IF app.contact_withdrawn(customer, channel) THEN
    why := why || 'contact_withdrawn'::text;
  END IF;
  IF coalesce((SELECT p.restricted FROM app.processing_restriction p WHERE p.tenant_id = NEW.tenant_id
               AND p.customer_id IN (SELECT app.governance_family(NEW.tenant_id, customer))
               AND p.processing = 'reply_send' ORDER BY p.seq DESC LIMIT 1), false) THEN
    why := why || 'processing_restricted'::text;
  END IF;
  IF TG_OP = 'UPDATE' AND NOT coalesce((SELECT app.authz_holds(a.decided_by, 'action.approve') FROM app.approval a
        WHERE a.tenant_id = NEW.tenant_id AND a.action_id = NEW.id ORDER BY a.seq DESC LIMIT 1), false) THEN
    why := why || 'approver_not_permitted'::text;
  END IF;
  handler := app.human_has_conversation(NEW.receipt_id);
  IF handler IS NOT NULL AND handler IS DISTINCT FROM NEW.requested_by THEN
    why := why || 'taken_over'::text;
  END IF;
  IF cardinality(why) > 0 THEN
    NEW.state := 'denied';
    NEW.refusals := NEW.refusals || why;
    IF TG_OP = 'UPDATE' THEN
      NEW.started_at := NULL;
      NEW.finished_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- named to run after "guard", which has by then filled in what was asked for
CREATE TRIGGER y_contact BEFORE INSERT OR UPDATE OF state ON app.action FOR EACH ROW EXECUTE FUNCTION app.action_respects_contact();

RESET ROLE;

-- a hold over a customer is found through the link from their messages, also by the operator who erases one
GRANT SELECT (tenant_id, receipt_id, customer_id) ON app.interaction_customer TO mr_platform;
CREATE POLICY hold_check ON app.interaction_customer FOR SELECT TO mr_platform, mr_maintenance USING (true);
GRANT SELECT (tenant_id, id, merged_into) ON app.customer_entity TO mr_platform, mr_maintenance;
CREATE POLICY hold_check ON app.customer_entity FOR SELECT TO mr_platform, mr_maintenance USING (true);

-- ---- after a restore-------------------------------------------------------------------------------------------------------
-- A restore brings back what was erased since the backup. The journal is taken from the newer database (or kept from
-- before) and replayed into the restored one before it serves anyone.
CREATE FUNCTION platform.lifecycle_journal(p_operator uuid)
RETURNS TABLE (kind text, tenant_id uuid, subject_id uuid, at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  RETURN QUERY
    SELECT 'content_erasure', e.tenant_id, e.receipt_id, e.at FROM app.content_erasure e
    UNION ALL SELECT 'customer_erasure', e.tenant_id, e.customer_id, e.at FROM app.customer_erasure e
    UNION ALL SELECT 'hold_' || h.scope, h.tenant_id, h.subject_id, h.placed_at FROM app.governance_hold h WHERE h.released_at IS NULL
    -- what people asked us to stop doing, where it still stands: a restore would otherwise quietly start doing it again
    UNION ALL SELECT 'restriction_' || r.processing, r.tenant_id, r.customer_id, r.at FROM
      (SELECT DISTINCT ON (p.tenant_id, p.customer_id, p.processing) p.* FROM app.processing_restriction p
       ORDER BY p.tenant_id, p.customer_id, p.processing, p.seq DESC) r WHERE r.restricted
    UNION ALL SELECT 'consent_withdrawn', c.tenant_id, c.customer_id, c.at FROM
      (SELECT DISTINCT ON (x.tenant_id, x.customer_id, x.purpose) x.* FROM app.consent_record x
       ORDER BY x.tenant_id, x.customer_id, x.purpose, x.seq DESC) c WHERE c.status = 'withdrawn'
    UNION ALL SELECT 'contact_withdrawn_' || w.channel, w.tenant_id, w.customer_id, w.at FROM
      (SELECT DISTINCT ON (y.tenant_id, y.customer_id, y.channel) y.* FROM app.contact_preference y
       ORDER BY y.tenant_id, y.customer_id, y.channel, y.seq DESC) w WHERE w.status = 'withdrawn'
    ORDER BY 4;
END
$$;
REVOKE ALL ON FUNCTION platform.lifecycle_journal(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO mr_platform;
GRANT EXECUTE ON FUNCTION platform.lifecycle_journal(uuid) TO mr_platform;

COMMIT;
