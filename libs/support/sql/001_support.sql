-- migration: 001_support
-- domain: support
-- purpose: Phase 20. Support cases: intake from inbound messages, classification and priority, queues and assignment,
--   service levels in business time, escalation, notes, resolution and closure, case links, notifications, history.
-- compatibility: expand
-- recovery: forward-only: set app.support_settings.auto_intake to false to stop automatic case creation
-- tenant-impact: high
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies, triggers and revokes for the tables of this file, names fixed in the statements
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires authorization 001, execution 003 and ledger 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('support.read',      'See support cases, queues and their history', false),
  ('support.work',      'Work support cases: triage, take, note, reply, resolve', false),
  ('support.manage',    'Reassign others'' cases, override priority, approve resolutions, see restricted queues', false),
  ('support.configure', 'Set up queues, categories, service levels, calendars and templates', true);
INSERT INTO identity.role (name) VALUES ('support_manager');
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'support.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('support_agent', 'support.read'), ('support_agent', 'support.work'),
  ('support_manager', 'support.read'), ('support_manager', 'support.work'), ('support_manager', 'support.manage'),
  ('support_manager', 'support.configure');

CREATE SCHEMA support;
REVOKE ALL ON SCHEMA support FROM PUBLIC;
GRANT USAGE ON SCHEMA support TO mr_app;
GRANT USAGE, CREATE ON SCHEMA support TO mr_owner; -- the functions below are created as the owner
-- the tables below are the owner's and point at these, which are not
GRANT REFERENCES ON app.customer_entity, app.inbound_receipt, app.operation TO mr_owner;

SET ROLE mr_owner;

-- ---- configuration -------------------------------------------------------------------------------------------------------
CREATE TABLE app.support_calendar (
  tenant_id uuid NOT NULL REFERENCES platform.tenant (id),
  id        uuid NOT NULL DEFAULT gen_random_uuid(),
  name      text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  timezone  text NOT NULL,
  hours     jsonb NOT NULL, -- {"1":[["09:00","17:00"]], ... } with 1 = Monday; windows do not cross midnight
  holidays  date[] NOT NULL DEFAULT '{}',
  version   integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE app.support_queue (
  tenant_id           uuid NOT NULL REFERENCES platform.tenant (id),
  id                  uuid NOT NULL DEFAULT gen_random_uuid(),
  name                text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  restricted          boolean NOT NULL DEFAULT false, -- its cases are seen only by its members and managers
  calendar_id         uuid,
  assignment          text NOT NULL DEFAULT 'manual' CHECK (assignment IN ('manual', 'least_loaded')),
  capacity            integer NOT NULL DEFAULT 20 CHECK (capacity BETWEEN 1 AND 500),
  required_skill      text CHECK (required_skill ~ '^[a-z0-9_:-]{1,40}$'),
  escalation_queue_id uuid,
  active              boolean NOT NULL DEFAULT true,
  version             integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, calendar_id) REFERENCES app.support_calendar (tenant_id, id),
  FOREIGN KEY (tenant_id, escalation_queue_id) REFERENCES app.support_queue (tenant_id, id)
);
CREATE TABLE app.support_queue_member (
  tenant_id        uuid NOT NULL,
  queue_id         uuid NOT NULL,
  principal_id     uuid NOT NULL,
  skills           text[] NOT NULL DEFAULT '{}', -- for example billing, lang:fr
  available        boolean NOT NULL DEFAULT true,
  last_assigned_at timestamptz,
  PRIMARY KEY (tenant_id, queue_id, principal_id),
  FOREIGN KEY (tenant_id, queue_id) REFERENCES app.support_queue (tenant_id, id)
);
CREATE TABLE app.support_category (
  tenant_id                   uuid NOT NULL REFERENCES platform.tenant (id),
  id                          uuid NOT NULL DEFAULT gen_random_uuid(),
  code                        text NOT NULL CHECK (code ~ '^[a-z0-9_.]{2,60}$'),
  name                        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  parent_id                   uuid,
  queue_id                    uuid,
  impact                      smallint NOT NULL DEFAULT 2 CHECK (impact BETWEEN 1 AND 4),
  needs_verified_action       boolean NOT NULL DEFAULT false,
  needs_approval              boolean NOT NULL DEFAULT false,
  needs_customer_informed     boolean NOT NULL DEFAULT true,
  needs_customer_confirmation boolean NOT NULL DEFAULT false,
  active                      boolean NOT NULL DEFAULT true,
  version                     integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, parent_id) REFERENCES app.support_category (tenant_id, id),
  FOREIGN KEY (tenant_id, queue_id) REFERENCES app.support_queue (tenant_id, id)
);
CREATE TABLE app.support_sla (
  tenant_id              uuid NOT NULL REFERENCES platform.tenant (id),
  priority               smallint NOT NULL CHECK (priority BETWEEN 1 AND 4),
  first_response_minutes integer NOT NULL CHECK (first_response_minutes BETWEEN 1 AND 525600),
  resolution_minutes     integer NOT NULL CHECK (resolution_minutes BETWEEN 1 AND 525600),
  warning_percent        smallint NOT NULL DEFAULT 80 CHECK (warning_percent BETWEEN 1 AND 99),
  pause_on_customer      boolean NOT NULL DEFAULT true,
  pause_on_external      boolean NOT NULL DEFAULT false,
  version                integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, priority)
);
CREATE TABLE app.support_template (
  tenant_id uuid NOT NULL REFERENCES platform.tenant (id),
  id        uuid NOT NULL DEFAULT gen_random_uuid(),
  name      text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  language  text NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
  body      text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  active    boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE app.support_settings (
  tenant_id        uuid PRIMARY KEY REFERENCES platform.tenant (id),
  auto_intake      boolean NOT NULL DEFAULT false,
  intake_since     timestamptz, -- messages received earlier are not turned into cases
  reopen_days      integer NOT NULL DEFAULT 14 CHECK (reopen_days BETWEEN 0 AND 365),
  default_queue_id uuid,
  FOREIGN KEY (tenant_id, default_queue_id) REFERENCES app.support_queue (tenant_id, id)
);

-- ---- cases ---------------------------------------------------------------------------------------------------------------
CREATE TABLE app.support_counter (tenant_id uuid PRIMARY KEY REFERENCES platform.tenant (id), last bigint NOT NULL);

CREATE TABLE app.support_case (
  tenant_id            uuid NOT NULL REFERENCES platform.tenant (id),
  id                   uuid NOT NULL DEFAULT gen_random_uuid(),
  number               bigint NOT NULL,
  reference            text NOT NULL,
  state                text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'open', 'in_progress', 'waiting_customer',
                         'waiting_internal', 'waiting_external', 'resolution_proposed', 'resolved', 'closed', 'cancelled')),
  outcome              text CHECK (outcome IN ('resolved', 'duplicate', 'merged', 'invalid', 'no_response')),
  subject              text CHECK (length(subject) <= 200),
  origin               text NOT NULL CHECK (origin IN ('message', 'agent')),
  connection_id        uuid,
  sender_sha256        text,
  customer_id          uuid,
  category_id          uuid,
  queue_id             uuid,
  assigned_to          uuid,
  impact               smallint NOT NULL DEFAULT 2 CHECK (impact BETWEEN 1 AND 4),
  urgency              smallint NOT NULL DEFAULT 2 CHECK (urgency BETWEEN 1 AND 4),
  risk_flags           text[] NOT NULL DEFAULT '{}' CHECK (risk_flags <@ ARRAY['security', 'safety', 'payment_dispute', 'fraud',
                         'data_exposure', 'legal', 'account_compromise']),
  priority             smallint NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4), -- 1 is the most urgent
  priority_override    boolean NOT NULL DEFAULT false,
  language             text CHECK (language ~ '^[a-z]{2,3}$'),
  sla                  jsonb, -- the targets and calendar in force when set; NULL when none was configured
  first_response_due   timestamptz,
  resolution_due       timestamptz,
  first_responded_at   timestamptz,
  paused_at            timestamptz,
  remaining_minutes    integer,
  warned_at            timestamptz,
  response_breached_at timestamptz,
  resolution_breached_at timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  last_activity_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at          timestamptz,
  closed_at            timestamptz,
  reopen_count         integer NOT NULL DEFAULT 0,
  reopened_at          timestamptz,
  version              integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, category_id) REFERENCES app.support_category (tenant_id, id),
  FOREIGN KEY (tenant_id, queue_id) REFERENCES app.support_queue (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);
CREATE INDEX support_case_queue ON app.support_case (tenant_id, queue_id, state, priority, created_at);
CREATE INDEX support_case_mine ON app.support_case (tenant_id, assigned_to, state);
CREATE INDEX support_case_sender ON app.support_case (tenant_id, connection_id, sender_sha256, last_activity_at);
CREATE INDEX support_case_due ON app.support_case (tenant_id, resolution_due) WHERE state NOT IN ('resolved', 'closed', 'cancelled');

CREATE TABLE app.case_interaction (
  tenant_id  uuid NOT NULL,
  receipt_id uuid NOT NULL, -- one message belongs to one case
  case_id    uuid NOT NULL,
  how        text NOT NULL CHECK (how IN ('intake', 'reply', 'agent', 'split')),
  linked_by  uuid,
  at         timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id)
);
CREATE INDEX case_interaction_case ON app.case_interaction (tenant_id, case_id, at);

CREATE TABLE app.case_operation (
  tenant_id    uuid NOT NULL,
  operation_id uuid NOT NULL,
  case_id      uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('message', 'action')),
  linked_by    uuid,
  at           timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, operation_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.operation (tenant_id, id)
);
CREATE INDEX case_operation_case ON app.case_operation (tenant_id, case_id);

CREATE TABLE app.case_note ( -- internal only: nothing reads this table to send anything
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id    uuid NOT NULL,
  restricted boolean NOT NULL DEFAULT false, -- its author and managers only
  body       text CHECK (length(btrim(body)) BETWEEN 1 AND 4000), -- NULL once erased
  author     uuid NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);

CREATE TABLE app.case_history (
  tenant_id uuid NOT NULL,
  seq       bigint GENERATED ALWAYS AS IDENTITY,
  case_id   uuid NOT NULL,
  kind      text NOT NULL,
  detail    jsonb NOT NULL DEFAULT '{}', -- identifiers, states and codes; no message or note text
  actor     uuid, -- NULL: the system
  at        timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);
CREATE INDEX case_history_case ON app.case_history (tenant_id, case_id, seq);

CREATE TABLE app.case_classification (
  tenant_id   uuid NOT NULL,
  seq         bigint GENERATED ALWAYS AS IDENTITY,
  case_id     uuid NOT NULL,
  category_id uuid NOT NULL,
  source      text NOT NULL CHECK (source IN ('customer', 'rule', 'agent', 'ai_accepted', 'external', 'correction')),
  reason      text CHECK (length(reason) <= 500),
  by          uuid NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES app.support_category (tenant_id, id)
);

CREATE TABLE app.case_escalation (
  tenant_id       uuid NOT NULL,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id         uuid NOT NULL,
  trigger_code    text NOT NULL CHECK (trigger_code ~ '^[a-z_]+(:[a-z_]+)?$'),
  state           text NOT NULL DEFAULT 'triggered' CHECK (state IN ('triggered', 'acknowledged', 'resolved', 'cancelled')),
  from_queue      uuid,
  to_queue        uuid,
  note            text CHECK (length(note) <= 1000),
  raised_by       uuid,
  acknowledged_by uuid,
  closed_by       uuid,
  raised_at       timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  correlation_id  uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);
CREATE UNIQUE INDEX case_escalation_live ON app.case_escalation (tenant_id, case_id, trigger_code)
  WHERE state IN ('triggered', 'acknowledged');

CREATE TABLE app.case_resolution (
  tenant_id               uuid NOT NULL,
  id                      uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id                 uuid NOT NULL,
  category                text NOT NULL CHECK (category IN ('information', 'technical_fix', 'account_fix', 'order_addressed',
                            'replacement', 'refund', 'service_restored', 'complaint_investigated', 'education', 'referred',
                            'provider_resolution', 'other')),
  summary                 text NOT NULL CHECK (length(btrim(summary)) BETWEEN 10 AND 2000),
  operation_id            uuid, -- the external action that carried it out
  informed_operation_id   uuid, -- the message that told the customer
  confirmation_receipt_id uuid, -- the customer's message confirming
  requires                jsonb NOT NULL DEFAULT '{}', -- the category's requirements when proposed
  state                   text NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'accepted', 'rejected', 'superseded')),
  proposed_by             uuid NOT NULL,
  decided_by              uuid,
  proposed_at             timestamptz NOT NULL DEFAULT now(),
  decided_at              timestamptz,
  correlation_id          uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);
CREATE UNIQUE INDEX case_resolution_live ON app.case_resolution (tenant_id, case_id) WHERE state IN ('proposed', 'accepted');

CREATE TABLE app.case_link (
  tenant_id     uuid NOT NULL,
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id       uuid NOT NULL,
  other_case_id uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('related', 'duplicate_of', 'child_of', 'split_from', 'merged_into', 'follow_up_of')),
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  by            uuid,
  at            timestamptz NOT NULL DEFAULT now(),
  removed_at    timestamptz,
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id),
  FOREIGN KEY (tenant_id, other_case_id) REFERENCES app.support_case (tenant_id, id),
  CHECK (case_id <> other_case_id)
);

CREATE TABLE app.case_notification (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  principal_id uuid NOT NULL,
  case_id      uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('assigned', 'customer_reply', 'escalation', 'sla_warning', 'sla_breach', 'reopened',
                 'mention', 'request', 'request_answered')),
  marker       text NOT NULL, -- what it is about, so that a repeat of the same thing tells nobody twice
  at           timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  dismissed_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, principal_id, case_id, kind, marker),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);

-- ---- working together: asking a colleague, handing a case over, naming someone in a note ---------------------------------
CREATE TABLE app.case_request (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id    uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('handover', 'assistance', 'follow_up')),
  assignee   uuid NOT NULL,
  from_owner uuid, -- who held the case when a handover was asked
  detail     text NOT NULL CHECK (length(btrim(detail)) BETWEEN 10 AND 2000), -- why, where things stand and what is outstanding
  due_at     timestamptz,
  state      text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'declined', 'done', 'withdrawn')),
  answer     text CHECK (length(answer) <= 1000),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  correlation_id uuid GENERATED ALWAYS AS (case_id) STORED,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);
CREATE UNIQUE INDEX case_request_live ON app.case_request (tenant_id, case_id, kind, assignee) WHERE state IN ('open', 'accepted');
CREATE UNIQUE INDEX case_request_one_handover ON app.case_request (tenant_id, case_id) WHERE kind = 'handover' AND state = 'open';
CREATE INDEX case_request_assignee ON app.case_request (tenant_id, assignee, state);

CREATE TABLE app.case_mention (
  tenant_id    uuid NOT NULL,
  note_id      uuid NOT NULL,
  case_id      uuid NOT NULL,
  principal_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, note_id, principal_id),
  FOREIGN KEY (tenant_id, note_id) REFERENCES app.case_note (tenant_id, id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);

CREATE TABLE app.case_draft ( -- a reply being written; its writer's alone, sent by nothing
  tenant_id    uuid NOT NULL,
  case_id      uuid NOT NULL,
  principal_id uuid NOT NULL,
  body         text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id, principal_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES app.support_case (tenant_id, id)
);

-- when time was last acted on in a workspace, so that a screen can say how fresh service-level marks are
CREATE TABLE app.support_sweep (tenant_id uuid PRIMARY KEY REFERENCES platform.tenant (id), at timestamptz NOT NULL);

CREATE TABLE app.intake_failure (
  tenant_id  uuid NOT NULL,
  receipt_id uuid NOT NULL,
  attempts   integer NOT NULL DEFAULT 1,
  code       text NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, receipt_id)
);

-- ---- business time -------------------------------------------------------------------------------------------------------
CREATE FUNCTION support.calendar_valid(p_timezone text, p_hours jsonb) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog AS $$
DECLARE
  day record;
  w jsonb;
  last_end time;
  windows integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = p_timezone) OR jsonb_typeof(p_hours) <> 'object' THEN
    RETURN false;
  END IF;
  FOR day IN SELECT e.key, e.value FROM jsonb_each(p_hours) e LOOP
    IF day.key !~ '^[1-7]$' OR jsonb_typeof(day.value) <> 'array' THEN RETURN false; END IF;
    last_end := NULL;
    FOR w IN SELECT x FROM jsonb_array_elements(day.value) x LOOP
      IF coalesce(w ->> 0, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR coalesce(w ->> 1, '') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
         OR (w ->> 0)::time >= (w ->> 1)::time OR (last_end IS NOT NULL AND (w ->> 0)::time < last_end) THEN
        RETURN false;
      END IF;
      last_end := (w ->> 1)::time;
      windows := windows + 1;
    END LOOP;
  END LOOP;
  RETURN windows > 0;
END
$$;

-- p_calendar {timezone, hours, holidays}; NULL means round the clock. Local days and windows are turned into instants by the
-- database's time zone rules, so a day with a clock change has the length it really has.
CREATE FUNCTION support.add_minutes(p_calendar jsonb, p_from timestamptz, p_minutes integer) RETURNS timestamptz
LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE
  zone text := p_calendar ->> 'timezone';
  d date;
  w jsonb;
  s timestamptz;
  e timestamptz;
  remaining numeric := p_minutes * 60;
BEGIN
  IF p_calendar IS NULL THEN
    RETURN p_from + make_interval(mins => p_minutes);
  END IF;
  d := (p_from AT TIME ZONE zone)::date;
  FOR i IN 0 .. 3660 LOOP
    IF NOT coalesce(p_calendar -> 'holidays' ? (d + i)::text, false) THEN
      FOR w IN SELECT x FROM jsonb_array_elements(coalesce(p_calendar -> 'hours' -> extract(isodow FROM d + i)::text, '[]')) x LOOP
        s := greatest(((d + i) + (w ->> 0)::time) AT TIME ZONE zone, p_from);
        e := CASE WHEN w ->> 1 = '24:00' THEN ((d + i + 1) + time '00:00') AT TIME ZONE zone
                  ELSE ((d + i) + (w ->> 1)::time) AT TIME ZONE zone END;
        IF e > s THEN
          IF extract(epoch FROM e - s) >= remaining THEN
            RETURN s + make_interval(secs => remaining::double precision);
          END IF;
          remaining := remaining - extract(epoch FROM e - s);
        END IF;
      END LOOP;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'support: that target never falls within the calendar' USING ERRCODE = '23514';
END
$$;

CREATE FUNCTION support.minutes_between(p_calendar jsonb, p_from timestamptz, p_to timestamptz) RETURNS integer
LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE
  zone text := p_calendar ->> 'timezone';
  d date;
  w jsonb;
  s timestamptz;
  e timestamptz;
  total numeric := 0;
BEGIN
  IF p_to <= p_from THEN RETURN 0; END IF;
  IF p_calendar IS NULL THEN RETURN floor(extract(epoch FROM p_to - p_from) / 60); END IF;
  d := (p_from AT TIME ZONE zone)::date;
  WHILE d <= (p_to AT TIME ZONE zone)::date LOOP
    IF NOT coalesce(p_calendar -> 'holidays' ? d::text, false) THEN
      FOR w IN SELECT x FROM jsonb_array_elements(coalesce(p_calendar -> 'hours' -> extract(isodow FROM d)::text, '[]')) x LOOP
        s := greatest((d + (w ->> 0)::time) AT TIME ZONE zone, p_from);
        e := least(CASE WHEN w ->> 1 = '24:00' THEN ((d + 1) + time '00:00') AT TIME ZONE zone
                        ELSE (d + (w ->> 1)::time) AT TIME ZONE zone END, p_to);
        IF e > s THEN total := total + extract(epoch FROM e - s); END IF;
      END LOOP;
    END IF;
    d := d + 1;
  END LOOP;
  RETURN floor(total / 60);
END
$$;

-- ---- priority: impact and urgency, never tone. A risk flag is always priority 1 or 2. -------------------------------------
CREATE FUNCTION support.priority(p_impact smallint, p_urgency smallint, p_flags text[]) RETURNS smallint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT (CASE
    WHEN p_flags && ARRAY['security', 'safety', 'data_exposure', 'account_compromise'] THEN 1
    WHEN p_impact + p_urgency >= 7 THEN 1
    WHEN p_impact + p_urgency >= 6 OR cardinality(p_flags) > 0 THEN 2
    WHEN p_impact + p_urgency >= 4 THEN 3
    ELSE 4 END)::smallint
$$;

-- ---- who may see a case --------------------------------------------------------------------------------------------------
-- A runner has a workspace and no person. A person needs support.read, and membership or support.manage for a restricted queue.
CREATE FUNCTION support.person_may_see(p_person uuid, p_queue uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.authz_holds(p_person, 'support.read') AND (
    p_queue IS NULL
    OR NOT EXISTS (SELECT 1 FROM app.support_queue q WHERE q.tenant_id = app.current_tenant() AND q.id = p_queue AND q.restricted)
    OR EXISTS (SELECT 1 FROM app.support_queue_member m WHERE m.tenant_id = app.current_tenant() AND m.queue_id = p_queue
               AND m.principal_id = p_person)
    OR app.authz_holds(p_person, 'support.manage'))
$$;
CREATE FUNCTION support.may_see(p_queue uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.current_principal() IS NULL OR support.person_may_see(app.current_principal(), p_queue)
$$;

-- setup and intake failures: the runner, or a person who may read support. Being a member of the workspace is not enough.
CREATE FUNCTION support.may_read() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), 'support.read')
$$;

CREATE FUNCTION support.record(p_tenant uuid, p_case uuid, p_kind text, p_detail jsonb) RETURNS void
LANGUAGE sql SET search_path = pg_catalog AS $$
  INSERT INTO app.case_history (tenant_id, case_id, kind, detail, actor)
  VALUES (p_tenant, p_case, p_kind, p_detail, app.current_principal())
$$;

CREATE FUNCTION support.notify(p_tenant uuid, p_principal uuid, p_case uuid, p_kind text, p_marker text) RETURNS void
LANGUAGE sql SET search_path = pg_catalog AS $$
  INSERT INTO app.case_notification (tenant_id, principal_id, case_id, kind, marker)
  SELECT p_tenant, p_principal, p_case, p_kind, p_marker WHERE p_principal IS NOT NULL
  ON CONFLICT DO NOTHING
$$;

-- what a resolution still lacks: 'resolve' before a case is resolved, 'close' before it is closed
CREATE FUNCTION support.unmet(p_tenant uuid, p_resolution uuid, p_stage text) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE
  r app.case_resolution;
  missing text[] := '{}';
BEGIN
  SELECT * INTO r FROM app.case_resolution x WHERE x.tenant_id = p_tenant AND x.id = p_resolution;
  -- an action counts when the receiving system confirmed it or a person attested it, not when it merely answered
  IF (r.requires ->> 'verified_action')::boolean OR r.operation_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM app.case_operation c JOIN app.operation o ON o.tenant_id = c.tenant_id AND o.id = c.operation_id
         WHERE c.tenant_id = p_tenant AND c.case_id = r.case_id AND c.operation_id = r.operation_id AND c.kind = 'action'
           AND o.state = 'succeeded' AND o.evidence_level IN ('verified', 'attested') AND NOT o.contradicted) THEN
      missing := array_append(missing, 'verified_action');
    END IF;
  END IF;
  IF p_stage = 'close' THEN
    IF (r.requires ->> 'customer_informed')::boolean AND NOT EXISTS (
         SELECT 1 FROM app.case_operation c JOIN app.operation o ON o.tenant_id = c.tenant_id AND o.id = c.operation_id
         WHERE c.tenant_id = p_tenant AND c.case_id = r.case_id AND c.operation_id = r.informed_operation_id AND c.kind = 'message'
           AND o.state = 'succeeded') THEN
      missing := array_append(missing, 'customer_informed');
    END IF;
    IF (r.requires ->> 'customer_confirmation')::boolean AND NOT EXISTS (
         SELECT 1 FROM app.case_interaction i JOIN app.inbound_receipt m ON m.tenant_id = i.tenant_id AND m.id = i.receipt_id
         WHERE i.tenant_id = p_tenant AND i.case_id = r.case_id AND i.receipt_id = r.confirmation_receipt_id
           AND m.received_at > r.proposed_at) THEN
      missing := array_append(missing, 'customer_confirmation');
    END IF;
  END IF;
  RETURN missing;
END
$$;

-- ---- the case: every transition and protected field is decided here ------------------------------------------------------
CREATE FUNCTION support.case_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who      uuid := app.current_principal();
  manager  boolean;
  target   app.support_sla;
  calendar jsonb;
  open_states constant text[] := ARRAY['new', 'open', 'in_progress', 'waiting_customer', 'waiting_internal', 'waiting_external',
                                       'resolution_proposed'];
  resolution uuid;
  reopening boolean := false;
  was_paused boolean;
  is_paused boolean;
  retarget boolean := false;
BEGIN
  manager := who IS NOT NULL AND app.authz_holds(who, 'support.manage');
  IF TG_OP = 'INSERT' THEN
    IF who IS NOT NULL THEN
      PERFORM app.require('support.work');
      NEW.origin := 'agent';
    END IF;
    INSERT INTO app.support_counter AS c (tenant_id, last) VALUES (NEW.tenant_id, 1)
      ON CONFLICT (tenant_id) DO UPDATE SET last = c.last + 1 RETURNING last INTO NEW.number;
    NEW.reference := 'CS-' || lpad(NEW.number::text, 6, '0');
    NEW.state := 'new';
    NEW.outcome := NULL;
    NEW.assigned_to := NULL;
    NEW.priority := support.priority(NEW.impact, NEW.urgency, NEW.risk_flags);
    NEW.priority_override := false;
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.last_activity_at := now();
    NEW.first_responded_at := NULL;
    NEW.paused_at := NULL;
    NEW.remaining_minutes := NULL;
    NEW.warned_at := NULL;
    NEW.response_breached_at := NULL;
    NEW.resolution_breached_at := NULL;
    NEW.resolved_at := NULL;
    NEW.closed_at := NULL;
    NEW.reopen_count := 0;
    NEW.reopened_at := NULL;
    NEW.version := 1;
    retarget := true;
  ELSE
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.number <> OLD.number OR NEW.reference <> OLD.reference
       OR NEW.created_at <> OLD.created_at OR NEW.origin <> OLD.origin THEN
      RAISE EXCEPTION 'case: what identifies it does not change' USING ERRCODE = '55000';
    END IF;
    reopening := OLD.state IN ('resolved', 'closed') AND NEW.state = 'open';
    IF who IS NOT NULL THEN
      PERFORM app.require('support.work');
      -- what only the system establishes
      NEW.first_responded_at := OLD.first_responded_at;
      NEW.warned_at := OLD.warned_at;
      NEW.response_breached_at := OLD.response_breached_at;
      NEW.resolution_breached_at := OLD.resolution_breached_at;
      NEW.sender_sha256 := OLD.sender_sha256;
      IF NEW.customer_id IS DISTINCT FROM OLD.customer_id AND OLD.customer_id IS NOT NULL AND NOT manager THEN
        PERFORM app.require('support.manage');
      END IF;
      IF NEW.priority_override IS DISTINCT FROM OLD.priority_override
         OR (NEW.priority IS DISTINCT FROM OLD.priority AND NEW.priority_override) THEN
        PERFORM app.require('support.manage');
      END IF;
      IF NOT (OLD.risk_flags <@ NEW.risk_flags) THEN
        PERFORM app.require('support.manage'); -- anyone working cases may raise a flag, only a manager may lower one
      END IF;
      IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NOT manager
         AND (coalesce(OLD.assigned_to, who) <> who OR coalesce(NEW.assigned_to, who) <> who)
         -- accepting, in this very transaction, a handover that the case's owner addressed to oneself
         AND NOT (NEW.assigned_to = who AND EXISTS (SELECT 1 FROM app.case_request r WHERE r.tenant_id = NEW.tenant_id
               AND r.case_id = NEW.id AND r.kind = 'handover' AND r.state = 'accepted' AND r.assignee = who
               AND r.from_owner IS NOT DISTINCT FROM OLD.assigned_to AND r.decided_at = now())) THEN
        PERFORM app.require('support.manage'); -- taking a free case or releasing one's own needs no more
      END IF;
    END IF;

    IF NEW.state <> OLD.state AND NOT (
         (OLD.state = 'new' AND NEW.state IN ('open', 'cancelled'))
      OR (OLD.state IN ('open', 'in_progress', 'waiting_customer', 'waiting_internal', 'waiting_external')
          AND NEW.state IN ('open', 'in_progress', 'waiting_customer', 'waiting_internal', 'waiting_external',
                            'resolution_proposed', 'cancelled'))
      OR (OLD.state = 'resolution_proposed' AND NEW.state IN ('resolved', 'in_progress', 'open'))
      OR (OLD.state = 'resolved' AND NEW.state IN ('closed', 'open'))
      OR (OLD.state = 'closed' AND NEW.state = 'open')) THEN
      RAISE EXCEPTION 'case: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
    IF OLD.state = 'cancelled' THEN
      RAISE EXCEPTION 'case: a cancelled case is not changed' USING ERRCODE = '55000';
    END IF;

    -- assignment: an active member who may work cases, and of the queue the case is in
    IF NEW.assigned_to IS NOT NULL AND (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR NEW.queue_id IS DISTINCT FROM OLD.queue_id) THEN
      IF NOT app.authz_holds(NEW.assigned_to, 'support.work') THEN
        RAISE EXCEPTION 'case: that person cannot work cases' USING ERRCODE = '23514';
      END IF;
      IF NEW.queue_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM app.support_queue q JOIN app.support_queue_member m ON m.tenant_id = q.tenant_id AND m.queue_id = q.id
           WHERE q.tenant_id = NEW.tenant_id AND q.id = NEW.queue_id AND m.principal_id = NEW.assigned_to
             AND (q.required_skill IS NULL OR q.required_skill = ANY (m.skills))) THEN
        -- moving a case to a queue its owner is not in releases it
        IF NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
          NEW.assigned_to := NULL;
        ELSE
          RAISE EXCEPTION 'case: that person is not eligible for this queue' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    IF NEW.state = 'in_progress' AND NEW.assigned_to IS NULL THEN
      RAISE EXCEPTION 'case: work in progress has an owner' USING ERRCODE = '23514';
    END IF;

    IF NEW.state = 'resolution_proposed' AND OLD.state <> NEW.state AND NOT EXISTS (
         SELECT 1 FROM app.case_resolution r WHERE r.tenant_id = NEW.tenant_id AND r.case_id = NEW.id AND r.state = 'proposed') THEN
      RAISE EXCEPTION 'case: there is no resolution proposed' USING ERRCODE = '55000';
    END IF;
    IF NEW.state IN ('resolved', 'closed') AND NEW.state <> OLD.state THEN
      SELECT r.id INTO resolution FROM app.case_resolution r
        WHERE r.tenant_id = NEW.tenant_id AND r.case_id = NEW.id AND r.state = 'accepted';
      IF resolution IS NULL THEN
        RAISE EXCEPTION 'case: there is no accepted resolution' USING ERRCODE = '55000';
      END IF;
      IF cardinality(support.unmet(NEW.tenant_id, resolution, CASE WHEN NEW.state = 'closed' THEN 'close' ELSE 'resolve' END)) > 0 THEN
        RAISE EXCEPTION 'case: still required: %', array_to_string(support.unmet(NEW.tenant_id, resolution,
          CASE WHEN NEW.state = 'closed' THEN 'close' ELSE 'resolve' END), ', ') USING ERRCODE = '55000';
      END IF;
      IF NEW.state = 'closed' AND EXISTS (SELECT 1 FROM app.case_escalation e WHERE e.tenant_id = NEW.tenant_id AND e.case_id = NEW.id
           AND e.state IN ('triggered', 'acknowledged') AND e.trigger_code LIKE 'risk:%') THEN
        RAISE EXCEPTION 'case: a risk escalation is still open' USING ERRCODE = '55000';
      END IF;
      NEW.outcome := 'resolved';
      IF NEW.state = 'resolved' THEN NEW.resolved_at := now(); ELSE NEW.closed_at := now(); END IF;
    ELSIF NEW.state = 'cancelled' THEN
      IF NEW.outcome IS NULL OR NEW.outcome = 'resolved' THEN
        RAISE EXCEPTION 'case: say why it is cancelled' USING ERRCODE = '23514';
      END IF;
      IF cardinality(OLD.risk_flags) > 0 AND who IS NOT NULL THEN PERFORM app.require('support.manage'); END IF;
      NEW.closed_at := now();
    ELSIF NOT reopening THEN
      NEW.outcome := OLD.outcome;
      NEW.resolved_at := OLD.resolved_at;
      NEW.closed_at := OLD.closed_at;
    END IF;

    IF reopening THEN
      NEW.outcome := NULL;
      NEW.resolved_at := NULL;
      NEW.closed_at := NULL;
      NEW.reopen_count := OLD.reopen_count + 1;
      NEW.reopened_at := now();
      NEW.warned_at := NULL;
      NEW.resolution_breached_at := NULL; -- the earlier breach stays in the history
    ELSE
      NEW.reopen_count := OLD.reopen_count;
      NEW.reopened_at := OLD.reopened_at;
    END IF;

    IF NOT NEW.priority_override THEN
      NEW.priority := support.priority(NEW.impact, NEW.urgency, NEW.risk_flags);
    END IF;
    retarget := NEW.priority <> OLD.priority OR NEW.queue_id IS DISTINCT FROM OLD.queue_id OR reopening;
    NEW.updated_at := now();
    NEW.version := OLD.version + CASE WHEN (NEW.state, NEW.queue_id, NEW.assigned_to, NEW.category_id, NEW.priority, NEW.impact,
        NEW.urgency, NEW.risk_flags, NEW.subject, NEW.customer_id)
      IS DISTINCT FROM (OLD.state, OLD.queue_id, OLD.assigned_to, OLD.category_id, OLD.priority, OLD.impact, OLD.urgency,
        OLD.risk_flags, OLD.subject, OLD.customer_id) THEN 1 ELSE 0 END;
  END IF;

  -- service level: taken from configuration only when priority or queue changes, then kept with the case
  IF retarget THEN
    SELECT * INTO target FROM app.support_sla s WHERE s.tenant_id = NEW.tenant_id AND s.priority = NEW.priority;
    SELECT jsonb_build_object('timezone', c.timezone, 'hours', c.hours, 'holidays', to_jsonb(c.holidays), 'version', c.version)
      INTO calendar FROM app.support_queue q JOIN app.support_calendar c ON c.tenant_id = q.tenant_id AND c.id = q.calendar_id
      WHERE q.tenant_id = NEW.tenant_id AND q.id = NEW.queue_id;
    IF target.tenant_id IS NULL THEN
      NEW.sla := NULL;
      NEW.first_response_due := NULL;
      NEW.resolution_due := NULL;
    ELSE
      NEW.sla := jsonb_build_object('priority', target.priority, 'first', target.first_response_minutes,
        'resolution', target.resolution_minutes, 'warning', target.warning_percent, 'pauseCustomer', target.pause_on_customer,
        'pauseExternal', target.pause_on_external, 'version', target.version, 'calendar', calendar);
      NEW.first_response_due := support.add_minutes(calendar, NEW.created_at, target.first_response_minutes);
      NEW.resolution_due := support.add_minutes(calendar, coalesce(NEW.reopened_at, NEW.created_at), target.resolution_minutes);
    END IF;
  ELSE
    NEW.sla := OLD.sla;
    NEW.first_response_due := OLD.first_response_due;
    NEW.resolution_due := OLD.resolution_due;
  END IF;

  -- pausing: only the waiting states the service level names stop the clock
  IF TG_OP = 'UPDATE' AND NEW.sla IS NOT NULL THEN
    was_paused := OLD.paused_at IS NOT NULL;
    is_paused := (NEW.state = 'waiting_customer' AND (NEW.sla ->> 'pauseCustomer')::boolean)
              OR (NEW.state = 'waiting_external' AND (NEW.sla ->> 'pauseExternal')::boolean);
    calendar := CASE WHEN jsonb_typeof(NEW.sla -> 'calendar') = 'object' THEN NEW.sla -> 'calendar' END;
    IF is_paused AND NOT was_paused THEN
      NEW.paused_at := now();
      NEW.remaining_minutes := support.minutes_between(calendar, now(), NEW.resolution_due);
    ELSIF was_paused AND NOT is_paused THEN
      NEW.resolution_due := support.add_minutes(calendar, now(), OLD.remaining_minutes);
      NEW.paused_at := NULL;
      NEW.remaining_minutes := NULL;
    ELSE
      NEW.paused_at := OLD.paused_at;
      NEW.remaining_minutes := OLD.remaining_minutes;
      IF was_paused THEN NEW.resolution_due := OLD.resolution_due; END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a_case_guard BEFORE INSERT OR UPDATE ON app.support_case FOR EACH ROW EXECUTE FUNCTION support.case_guard();

CREATE FUNCTION support.case_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  flag text;
  escalate_to uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM support.record(NEW.tenant_id, NEW.id, 'created', jsonb_build_object('origin', NEW.origin, 'priority', NEW.priority,
      'queueId', NEW.queue_id));
  ELSE
    IF NEW.state <> OLD.state THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, CASE WHEN NEW.reopen_count > OLD.reopen_count THEN 'reopened' ELSE 'state' END,
        jsonb_build_object('from', OLD.state, 'to', NEW.state, 'outcome', NEW.outcome));
    END IF;
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, 'assignment', jsonb_build_object('from', OLD.assigned_to, 'to', NEW.assigned_to,
        'queueId', NEW.queue_id, 'method', CASE WHEN app.current_principal() IS NULL THEN 'automatic' ELSE 'manual' END));
    END IF;
    IF NEW.queue_id IS DISTINCT FROM OLD.queue_id THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, 'queue', jsonb_build_object('from', OLD.queue_id, 'to', NEW.queue_id));
    END IF;
    IF NEW.priority <> OLD.priority OR NEW.risk_flags <> OLD.risk_flags THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, 'priority', jsonb_build_object('from', OLD.priority, 'to', NEW.priority,
        'flags', NEW.risk_flags, 'override', NEW.priority_override));
    END IF;
    IF NEW.paused_at IS DISTINCT FROM OLD.paused_at THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, CASE WHEN NEW.paused_at IS NULL THEN 'sla_resumed' ELSE 'sla_paused' END,
        jsonb_build_object('resolutionDue', NEW.resolution_due, 'remainingMinutes', NEW.remaining_minutes));
    ELSIF NEW.resolution_due IS DISTINCT FROM OLD.resolution_due THEN
      PERFORM support.record(NEW.tenant_id, NEW.id, 'sla_target', jsonb_build_object('from', OLD.resolution_due,
        'to', NEW.resolution_due, 'sla', NEW.sla - 'calendar'));
    END IF;
    IF NEW.reopen_count > OLD.reopen_count THEN
      UPDATE app.case_resolution SET state = 'superseded' WHERE tenant_id = NEW.tenant_id AND case_id = NEW.id AND state = 'accepted';
      PERFORM support.notify(NEW.tenant_id, NEW.assigned_to, NEW.id, 'reopened', NEW.reopen_count::text);
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    IF NEW.assigned_to IS DISTINCT FROM app.current_principal() THEN
      PERFORM support.notify(NEW.tenant_id, NEW.assigned_to, NEW.id, 'assigned', NEW.version::text);
    END IF;
  END IF;
  -- a risk flag escalates by itself; nothing a model suggests can take this away
  FOREACH flag IN ARRAY NEW.risk_flags LOOP
    IF TG_OP = 'INSERT' OR NOT flag = ANY (OLD.risk_flags) THEN
      SELECT q.escalation_queue_id INTO escalate_to FROM app.support_queue q WHERE q.tenant_id = NEW.tenant_id AND q.id = NEW.queue_id;
      INSERT INTO app.case_escalation (tenant_id, case_id, trigger_code, from_queue, to_queue)
      VALUES (NEW.tenant_id, NEW.id, 'risk:' || flag, NEW.queue_id, escalate_to) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  IF TG_OP = 'INSERT' OR (NEW.state, NEW.priority, NEW.assigned_to) IS DISTINCT FROM (OLD.state, OLD.priority, OLD.assigned_to) THEN
    INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
    VALUES (NEW.tenant_id, 'case.state_changed', 1, 'support_case', NEW.id, NEW.id, now(), jsonb_build_object('caseId', NEW.id,
      'state', NEW.state, 'priority', NEW.priority::text, 'assigned', CASE WHEN NEW.assigned_to IS NULL THEN 'no' ELSE 'yes' END));
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER case_after AFTER INSERT OR UPDATE ON app.support_case FOR EACH ROW EXECUTE FUNCTION support.case_after();

-- ---- records about a case ------------------------------------------------------------------------------------------------
CREATE FUNCTION support.child_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF who IS NOT NULL THEN
    PERFORM app.require('support.work');
    IF NOT EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id) THEN
      RAISE EXCEPTION 'no such case' USING ERRCODE = '42501'; -- row security hides what the person may not see
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'case_note' THEN
    IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a note is written by a person' USING ERRCODE = '42501'; END IF;
    NEW.author := who;
    NEW.at := now();
  ELSIF TG_TABLE_NAME IN ('case_interaction', 'case_operation') THEN
    NEW.linked_by := who;
    NEW.at := now();
  ELSIF TG_TABLE_NAME = 'case_classification' THEN
    IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a classification is a person''s' USING ERRCODE = '42501'; END IF;
    NEW.by := who;
    NEW.at := now();
  ELSIF TG_TABLE_NAME = 'case_link' THEN
    IF who IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.other_case_id) THEN
      RAISE EXCEPTION 'no such case' USING ERRCODE = '42501';
    END IF;
    NEW.by := who;
    NEW.at := now();
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION support.child_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  owner uuid;
BEGIN
  SELECT c.assigned_to INTO owner FROM app.support_case c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id;
  IF TG_TABLE_NAME = 'case_note' THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, 'note', jsonb_build_object('noteId', NEW.id, 'restricted', NEW.restricted));
  ELSIF TG_TABLE_NAME = 'case_interaction' THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, 'customer_message', jsonb_build_object('receiptId', NEW.receipt_id, 'how', NEW.how));
    UPDATE app.support_case SET last_activity_at = now() WHERE tenant_id = NEW.tenant_id AND id = NEW.case_id;
    PERFORM support.notify(NEW.tenant_id, owner, NEW.case_id, 'customer_reply', NEW.receipt_id::text);
  ELSIF TG_TABLE_NAME = 'case_operation' THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, 'action_linked',
      jsonb_build_object('operationId', NEW.operation_id, 'kind', NEW.kind));
  ELSIF TG_TABLE_NAME = 'case_classification' THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, 'classified',
      jsonb_build_object('categoryId', NEW.category_id, 'source', NEW.source));
  ELSIF TG_TABLE_NAME = 'case_link' THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, CASE WHEN TG_OP = 'INSERT' THEN 'linked' ELSE 'unlinked' END,
      jsonb_build_object('otherCaseId', NEW.other_case_id, 'kind', NEW.kind));
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION support.note_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- the one change a note allows: the system erasing its text when its customer has been erased
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NULL AND NEW.body IS NULL
     AND (to_jsonb(NEW) - 'body') = (to_jsonb(OLD) - 'body') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'case: a note is not edited or removed' USING ERRCODE = '55000';
END
$$;

CREATE FUNCTION support.escalation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
  target uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NOT NULL AND pg_trigger_depth() < 2 THEN
      PERFORM app.require('support.work');
      IF NOT EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id) THEN
        RAISE EXCEPTION 'no such case' USING ERRCODE = '42501';
      END IF;
      IF NEW.trigger_code LIKE 'risk:%' OR NEW.trigger_code LIKE 'sla%' THEN
        RAISE EXCEPTION 'escalation: risk and service-level escalations are raised by the system' USING ERRCODE = '42501';
      END IF;
    END IF;
    SELECT c.queue_id, coalesce(NEW.to_queue, q.escalation_queue_id) INTO NEW.from_queue, target
      FROM app.support_case c LEFT JOIN app.support_queue q ON q.tenant_id = c.tenant_id AND q.id = c.queue_id
      WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id;
    NEW.to_queue := target;
    NEW.state := 'triggered';
    NEW.raised_by := who;
    NEW.raised_at := now();
    RETURN NEW;
  END IF;
  IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: an escalation is handled by a person' USING ERRCODE = '42501'; END IF;
  PERFORM app.require('support.work');
  IF (NEW.case_id, NEW.trigger_code, NEW.raised_at) <> (OLD.case_id, OLD.trigger_code, OLD.raised_at) THEN
    RAISE EXCEPTION 'escalation: what was raised is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'triggered' AND NEW.state = 'acknowledged' THEN
    NEW.acknowledged_by := who;
  ELSIF OLD.state = 'acknowledged' AND NEW.state = 'resolved' THEN
    IF NEW.note IS NULL OR length(btrim(NEW.note)) < 10 THEN
      RAISE EXCEPTION 'escalation: say what was done' USING ERRCODE = '23514';
    END IF;
    IF OLD.trigger_code LIKE 'risk:%' THEN PERFORM app.require('support.manage'); END IF;
    NEW.closed_by := who;
    NEW.closed_at := now();
  ELSIF OLD.state IN ('triggered', 'acknowledged') AND NEW.state = 'cancelled' THEN
    IF OLD.trigger_code LIKE 'risk:%' OR OLD.trigger_code LIKE 'sla%' THEN
      RAISE EXCEPTION 'escalation: this one cannot be cancelled' USING ERRCODE = '55000';
    END IF;
    PERFORM app.require('support.manage');
    NEW.closed_by := who;
    NEW.closed_at := now();
  ELSE
    RAISE EXCEPTION 'escalation: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION support.escalation_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM support.record(NEW.tenant_id, NEW.case_id, 'escalation',
    jsonb_build_object('escalationId', NEW.id, 'trigger', NEW.trigger_code, 'state', NEW.state, 'toQueue', NEW.to_queue));
  IF TG_OP = 'INSERT' THEN
    INSERT INTO app.case_notification (tenant_id, principal_id, case_id, kind, marker)
    SELECT NEW.tenant_id, m.principal_id, NEW.case_id, 'escalation', NEW.id::text FROM app.support_queue_member m
    WHERE m.tenant_id = NEW.tenant_id AND m.queue_id = coalesce(NEW.to_queue, NEW.from_queue)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION support.resolution_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
  requires jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a resolution is proposed by a person' USING ERRCODE = '42501'; END IF;
    PERFORM app.require('support.work');
    SELECT jsonb_build_object('verified_action', g.needs_verified_action, 'approval', g.needs_approval,
        'customer_informed', g.needs_customer_informed, 'customer_confirmation', g.needs_customer_confirmation)
      INTO requires FROM app.support_case c JOIN app.support_category g ON g.tenant_id = c.tenant_id AND g.id = c.category_id
      WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id;
    IF requires IS NULL THEN
      RAISE EXCEPTION 'resolution: classify the case first' USING ERRCODE = '55000';
    END IF;
    NEW.requires := requires;
    NEW.state := 'proposed';
    NEW.proposed_by := who;
    NEW.proposed_at := now();
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.case_id, NEW.category, NEW.summary, NEW.requires, NEW.proposed_by, NEW.proposed_at)
     IS DISTINCT FROM (OLD.case_id, OLD.category, OLD.summary, OLD.requires, OLD.proposed_by, OLD.proposed_at) THEN
    RAISE EXCEPTION 'resolution: what was proposed is not rewritten; reject it and propose again' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = OLD.state THEN -- attaching the evidence as it arrives
    IF OLD.state NOT IN ('proposed', 'accepted') THEN
      RAISE EXCEPTION 'resolution: it is over' USING ERRCODE = '55000';
    END IF;
  ELSIF OLD.state = 'proposed' AND NEW.state = 'accepted' THEN
    IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a person accepts a resolution' USING ERRCODE = '42501'; END IF;
    IF (OLD.requires ->> 'approval')::boolean THEN
      PERFORM app.require('support.manage');
      IF who = OLD.proposed_by THEN
        RAISE EXCEPTION 'resolution: someone else must approve it' USING ERRCODE = '42501';
      END IF;
    END IF;
    NEW.decided_by := who;
    NEW.decided_at := now();
  ELSIF OLD.state = 'proposed' AND NEW.state = 'rejected' THEN
    NEW.decided_by := who;
    NEW.decided_at := now();
  ELSIF NOT (OLD.state = 'accepted' AND NEW.state = 'superseded' AND pg_trigger_depth() >= 2) THEN
    RAISE EXCEPTION 'resolution: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION support.resolution_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.state <> OLD.state THEN
    PERFORM support.record(NEW.tenant_id, NEW.case_id, 'resolution',
      jsonb_build_object('resolutionId', NEW.id, 'category', NEW.category, 'state', NEW.state, 'operationId', NEW.operation_id));
  END IF;
  RETURN NULL;
END
$$;

-- ---- requests between colleagues: asking changes nothing; only the person asked can take a case over -----------------------
CREATE FUNCTION support.request_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
  c app.support_case;
BEGIN
  IF who IS NULL THEN RAISE EXCEPTION 'authorization denied: a request is a person''s' USING ERRCODE = '42501'; END IF;
  PERFORM app.require('support.work');
  SELECT * INTO c FROM app.support_case x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no such case' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF c.state IN ('closed', 'cancelled') THEN RAISE EXCEPTION 'request: the case is finished' USING ERRCODE = '55000'; END IF;
    IF NEW.assignee = who OR NOT app.authz_holds(NEW.assignee, 'support.work')
       OR NOT support.person_may_see(NEW.assignee, c.queue_id) THEN
      RAISE EXCEPTION 'request: that person cannot take this on' USING ERRCODE = '23514';
    END IF;
    IF NEW.kind = 'handover' AND c.assigned_to IS DISTINCT FROM who AND NOT app.authz_holds(who, 'support.manage') THEN
      RAISE EXCEPTION 'authorization denied: support.manage' USING ERRCODE = '42501';
    END IF;
    NEW.from_owner := c.assigned_to;
    NEW.state := 'open';
    NEW.answer := NULL;
    NEW.decided_at := NULL;
    NEW.created_by := who;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF (NEW.case_id, NEW.kind, NEW.assignee, NEW.detail, NEW.created_by, NEW.from_owner)
     IS DISTINCT FROM (OLD.case_id, OLD.kind, OLD.assignee, OLD.detail, OLD.created_by, OLD.from_owner) THEN
    RAISE EXCEPTION 'request: what was asked is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NOT ((OLD.state = 'open' AND NEW.state IN ('accepted', 'declined') AND who = OLD.assignee)
       OR (OLD.state = 'accepted' AND NEW.state = 'done' AND who = OLD.assignee)
       OR (OLD.state = 'open' AND NEW.state = 'withdrawn' AND who = OLD.created_by)) THEN
    RAISE EXCEPTION 'request: that is not for you to change in its current state' USING ERRCODE = '55000';
  END IF;
  -- a handover accepted after the case moved on would take it from somebody who never offered it
  IF NEW.state = 'accepted' AND OLD.kind = 'handover' AND c.assigned_to IS DISTINCT FROM OLD.from_owner THEN
    RAISE EXCEPTION 'request: the case has changed hands since this was asked' USING ERRCODE = '55000';
  END IF;
  NEW.decided_at := now();
  RETURN NEW;
END
$$;

CREATE FUNCTION support.request_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM support.record(NEW.tenant_id, NEW.case_id, NEW.kind, jsonb_build_object('requestId', NEW.id, 'state', NEW.state,
    'assignee', NEW.assignee, 'fromOwner', NEW.from_owner));
  IF TG_OP = 'INSERT' THEN
    PERFORM support.notify(NEW.tenant_id, NEW.assignee, NEW.case_id, 'request', NEW.id::text);
  ELSE
    IF NEW.state = 'accepted' AND NEW.kind = 'handover' THEN
      UPDATE app.support_case SET assigned_to = NEW.assignee WHERE tenant_id = NEW.tenant_id AND id = NEW.case_id;
    END IF;
    PERFORM support.notify(NEW.tenant_id,
      CASE WHEN NEW.state = 'withdrawn' THEN NEW.assignee ELSE NEW.created_by END, NEW.case_id, 'request_answered',
      NEW.id::text || ':' || NEW.state);
  END IF;
  RETURN NULL;
END
$$;

-- only the writer of a note names people in it, and only people who could read that note
CREATE FUNCTION support.mention_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  n record;
BEGIN
  SELECT x.case_id, x.restricted, x.author, c.queue_id INTO n FROM app.case_note x
    JOIN app.support_case c ON c.tenant_id = x.tenant_id AND c.id = x.case_id
    WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.note_id;
  IF NOT FOUND OR n.author IS DISTINCT FROM app.current_principal() THEN
    RAISE EXCEPTION 'authorization denied: only the writer of a note names people in it' USING ERRCODE = '42501';
  END IF;
  IF NOT support.person_may_see(NEW.principal_id, n.queue_id)
     OR (n.restricted AND NOT app.authz_holds(NEW.principal_id, 'support.manage')) THEN
    RAISE EXCEPTION 'mention: that person could not read this note' USING ERRCODE = '23514';
  END IF;
  NEW.case_id := n.case_id;
  RETURN NEW;
END
$$;
CREATE FUNCTION support.mention_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM support.notify(NEW.tenant_id, NEW.principal_id, NEW.case_id, 'mention', NEW.note_id::text);
  RETURN NULL;
END
$$;

-- ---- configuration is changed by those who configure, and counted ---------------------------------------------------------
CREATE FUNCTION support.config_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF who IS NULL THEN
    -- the assignment sweep records when a member was last given a case, and nothing else
    IF TG_TABLE_NAME = 'support_queue_member' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - 'last_assigned_at') = (to_jsonb(OLD) - 'last_assigned_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'authorization denied: support setup is changed by a person' USING ERRCODE = '42501';
  END IF;
  -- saying whether one is available is one's own business, and changes nothing else
  IF TG_TABLE_NAME = 'support_queue_member' AND TG_OP = 'UPDATE' THEN
    IF OLD.principal_id = who AND (to_jsonb(NEW) - 'available') = (to_jsonb(OLD) - 'available') THEN
      PERFORM app.require('support.work');
      RETURN NEW;
    END IF;
  END IF;
  PERFORM app.require('support.configure');
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_TABLE_NAME = 'support_calendar' THEN
    IF NOT support.calendar_valid(NEW.timezone, NEW.hours) THEN
      RAISE EXCEPTION 'calendar: an unknown time zone or impossible hours' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'support_settings' THEN
    NEW.intake_since := CASE WHEN NOT NEW.auto_intake THEN NULL
      WHEN TG_OP = 'UPDATE' AND OLD.auto_intake THEN OLD.intake_since ELSE now() END;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('support_calendar', 'support_queue', 'support_category', 'support_sla') THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION support.config_after() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF app.current_principal() IS NULL THEN RETURN NULL; END IF; -- the sweep's assignment bookkeeping is not a setup change
  INSERT INTO app.support_config_change (tenant_id, table_name, operation, detail, actor)
  VALUES (CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END, TG_TABLE_NAME, lower(TG_OP),
    CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END - 'body', app.current_principal());
  RETURN NULL;
END
$$;
CREATE TABLE app.support_config_change (
  tenant_id  uuid NOT NULL,
  seq        bigint GENERATED ALWAYS AS IDENTITY,
  table_name text NOT NULL,
  operation  text NOT NULL,
  detail     jsonb NOT NULL,
  actor      uuid,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);

-- ---- customer messages are ordinary external actions, tied to a case ------------------------------------------------------
CREATE FUNCTION support.message_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  c app.support_case;
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a customer message is asked for by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  SELECT * INTO c FROM app.support_case x WHERE x.tenant_id = NEW.tenant_id AND x.reference = NEW.payload ->> 'caseReference';
  IF NOT FOUND OR c.state IN ('closed', 'cancelled') THEN
    RAISE EXCEPTION 'message: no open case of that reference' USING ERRCODE = '55000';
  END IF;
  -- only an answer to a message of this very case, so that nobody is written to through someone else's case
  IF NOT EXISTS (SELECT 1 FROM app.case_interaction i JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
       WHERE i.tenant_id = NEW.tenant_id AND i.case_id = c.id AND r.provider_message_id = NEW.payload ->> 'inReplyTo') THEN
    RAISE EXCEPTION 'message: it must answer a message of this case' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE FUNCTION support.message_link() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.case_operation (tenant_id, operation_id, case_id, kind)
  SELECT NEW.tenant_id, NEW.id, c.id, 'message' FROM app.support_case c
  WHERE c.tenant_id = NEW.tenant_id AND c.reference = NEW.payload ->> 'caseReference';
  RETURN NULL;
END
$$;

-- ---- intake: one message, one case, however often it is offered -----------------------------------------------------------
CREATE FUNCTION support.intake(p_receipt uuid) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  t        uuid := app.current_tenant();
  r        record;
  s        app.support_settings;
  sender   text;
  customer uuid;
  earlier  app.support_case;
  made     uuid;
BEGIN
  SELECT m.id, m.connection_id, encode(sha256(convert_to(coalesce('x:' || x.external_id, 'e:' || lower(x.email), 'p:' || x.phone), 'UTF8')), 'hex') AS who
    INTO r FROM app.inbound_receipt m LEFT JOIN app.interaction_sender x ON x.tenant_id = m.tenant_id AND x.receipt_id = m.id
    WHERE m.tenant_id = t AND m.id = p_receipt AND m.status = 'accepted';
  IF NOT FOUND THEN RETURN NULL; END IF;
  sender := r.who;
  PERFORM pg_advisory_xact_lock(hashtextextended('intake:' || t::text || ':' || r.connection_id::text || ':' || coalesce(sender, p_receipt::text), 0));
  SELECT i.case_id INTO made FROM app.case_interaction i WHERE i.tenant_id = t AND i.receipt_id = p_receipt;
  IF FOUND THEN RETURN made; END IF;
  SELECT * INTO s FROM app.support_settings x WHERE x.tenant_id = t;
  SELECT l.customer_id INTO customer FROM app.interaction_customer l WHERE l.tenant_id = t AND l.receipt_id = p_receipt;

  -- the same sender on the same connection within the conversation gap, and not identified as someone else
  IF sender IS NOT NULL THEN
    SELECT * INTO earlier FROM app.support_case c WHERE c.tenant_id = t AND c.connection_id = r.connection_id AND c.sender_sha256 = sender
      AND c.state <> 'cancelled' AND (customer IS NULL OR c.customer_id IS NULL OR c.customer_id = customer)
      AND c.last_activity_at > now() - CASE WHEN c.state IN ('resolved', 'closed')
            THEN make_interval(days => coalesce(s.reopen_days, 14)) ELSE interval '72 hours' END
      ORDER BY c.last_activity_at DESC LIMIT 1 FOR UPDATE;
  END IF;
  IF earlier.id IS NOT NULL AND earlier.state <> 'closed' THEN
    INSERT INTO app.case_interaction (tenant_id, receipt_id, case_id, how) VALUES (t, p_receipt, earlier.id, 'intake');
    IF earlier.state = 'resolved' THEN
      UPDATE app.support_case SET state = 'open' WHERE tenant_id = t AND id = earlier.id;
    ELSIF earlier.state = 'waiting_customer' THEN
      UPDATE app.support_case SET state = CASE WHEN earlier.assigned_to IS NULL THEN 'open' ELSE 'in_progress' END
        WHERE tenant_id = t AND id = earlier.id;
    END IF;
    RETURN earlier.id;
  END IF;

  INSERT INTO app.support_case (tenant_id, origin, connection_id, sender_sha256, customer_id, queue_id, number, reference)
  VALUES (t, 'message', r.connection_id, sender, customer, s.default_queue_id, 0, '') RETURNING id INTO made;
  INSERT INTO app.case_interaction (tenant_id, receipt_id, case_id, how) VALUES (t, p_receipt, made, 'intake');
  IF earlier.id IS NOT NULL THEN -- a reply to a closed case starts a new one that says so
    INSERT INTO app.case_link (tenant_id, case_id, other_case_id, kind, reason)
    VALUES (t, made, earlier.id, 'follow_up_of', 'The customer wrote again after the case was closed.');
  END IF;
  RETURN made;
END
$$;

CREATE FUNCTION support.intake_pending(p_limit integer) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  r record;
  done integer := 0;
BEGIN
  FOR r IN SELECT m.id FROM app.inbound_receipt m JOIN app.support_settings s ON s.tenant_id = m.tenant_id
      WHERE m.tenant_id = t AND s.auto_intake AND m.status = 'accepted' AND m.received_at >= s.intake_since
        AND NOT EXISTS (SELECT 1 FROM app.case_interaction i WHERE i.tenant_id = t AND i.receipt_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM app.intake_failure f WHERE f.tenant_id = t AND f.receipt_id = m.id AND f.attempts >= 5)
      ORDER BY m.received_at LIMIT p_limit LOOP
    BEGIN
      PERFORM support.intake(r.id);
      DELETE FROM app.intake_failure WHERE tenant_id = t AND receipt_id = r.id;
      done := done + 1;
    EXCEPTION WHEN OTHERS THEN -- kept and shown; five failures set it aside for a person
      INSERT INTO app.intake_failure AS f (tenant_id, receipt_id, code) VALUES (t, r.id, SQLSTATE)
      ON CONFLICT (tenant_id, receipt_id) DO UPDATE SET attempts = f.attempts + 1, code = excluded.code, at = now();
    END;
  END LOOP;
  RETURN done;
END
$$;

-- ---- the sweep: everything time brings, from what is stored, so that a restart or a second run changes nothing ------------
CREATE FUNCTION support.sweep() RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  t uuid := app.current_tenant();
  c record;
  m uuid;
  changed integer := 0;
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: the sweep is the system''s' USING ERRCODE = '42501';
  END IF;
  -- an identity established after intake
  UPDATE app.support_case k SET customer_id = l.customer_id FROM app.case_interaction i, app.interaction_customer l
    WHERE k.tenant_id = t AND k.customer_id IS NULL AND i.tenant_id = t AND i.case_id = k.id
      AND l.tenant_id = t AND l.receipt_id = i.receipt_id AND k.state <> 'cancelled';
  -- the first response is a person's message that the receiving system took: not a draft, not an automatic acknowledgement
  UPDATE app.support_case k SET first_responded_at = f.at FROM (
      SELECT x.case_id, min(o.finished_at) AS at FROM app.case_operation x
        JOIN app.operation o ON o.tenant_id = x.tenant_id AND o.id = x.operation_id
        WHERE x.tenant_id = t AND x.kind = 'message' AND o.state = 'succeeded' GROUP BY x.case_id
      UNION ALL
      SELECT i.case_id, min(a.finished_at) FROM app.case_interaction i
        JOIN app.action a ON a.tenant_id = i.tenant_id AND a.receipt_id = i.receipt_id
        WHERE i.tenant_id = t AND a.state = 'succeeded' GROUP BY i.case_id) f
    WHERE k.tenant_id = t AND k.id = f.case_id AND k.first_responded_at IS NULL;

  FOR c IN SELECT * FROM app.support_case k WHERE k.tenant_id = t AND k.sla IS NOT NULL
      AND k.state NOT IN ('resolved', 'closed', 'cancelled') AND k.paused_at IS NULL FOR UPDATE SKIP LOCKED LOOP
    IF c.response_breached_at IS NULL AND coalesce(c.first_responded_at, now()) > c.first_response_due THEN
      UPDATE app.support_case SET response_breached_at = now() WHERE tenant_id = t AND id = c.id;
      PERFORM support.record(t, c.id, 'sla_breach', jsonb_build_object('target', 'first_response', 'due', c.first_response_due));
      INSERT INTO app.case_escalation (tenant_id, case_id, trigger_code) VALUES (t, c.id, 'sla_response') ON CONFLICT DO NOTHING;
      PERFORM support.notify(t, c.assigned_to, c.id, 'sla_breach', 'response');
      changed := changed + 1;
    END IF;
    IF c.resolution_breached_at IS NULL AND now() > c.resolution_due THEN
      UPDATE app.support_case SET resolution_breached_at = now() WHERE tenant_id = t AND id = c.id;
      PERFORM support.record(t, c.id, 'sla_breach', jsonb_build_object('target', 'resolution', 'due', c.resolution_due));
      INSERT INTO app.case_escalation (tenant_id, case_id, trigger_code) VALUES (t, c.id, 'sla_resolution') ON CONFLICT DO NOTHING;
      PERFORM support.notify(t, c.assigned_to, c.id, 'sla_breach', 'resolution');
      changed := changed + 1;
    ELSIF c.warned_at IS NULL AND c.resolution_breached_at IS NULL AND support.minutes_between(
          CASE WHEN jsonb_typeof(c.sla -> 'calendar') = 'object' THEN c.sla -> 'calendar' END, now(), c.resolution_due)
          <= (c.sla ->> 'resolution')::integer * (100 - (c.sla ->> 'warning')::integer) / 100 THEN
      UPDATE app.support_case SET warned_at = now() WHERE tenant_id = t AND id = c.id;
      PERFORM support.record(t, c.id, 'sla_warning', jsonb_build_object('due', c.resolution_due));
      PERFORM support.notify(t, c.assigned_to, c.id, 'sla_warning', c.reopen_count::text);
      changed := changed + 1;
    END IF;
  END LOOP;

  -- automatic assignment, most urgent and then oldest first, to the least loaded eligible member
  FOR c IN SELECT k.tenant_id, k.id, k.queue_id, k.language, q.capacity, q.required_skill FROM app.support_case k
      JOIN app.support_queue q ON q.tenant_id = k.tenant_id AND q.id = k.queue_id
      WHERE k.tenant_id = t AND q.assignment = 'least_loaded' AND q.active AND k.assigned_to IS NULL AND k.state IN ('new', 'open')
      ORDER BY k.priority, k.created_at LIMIT 100 LOOP
    SELECT mm.principal_id INTO m FROM app.support_queue_member mm
      CROSS JOIN LATERAL (SELECT count(*) AS n FROM app.support_case o WHERE o.tenant_id = t AND o.assigned_to = mm.principal_id
        AND o.state NOT IN ('resolved', 'closed', 'cancelled')) load
      WHERE mm.tenant_id = t AND mm.queue_id = c.queue_id AND mm.available AND load.n < c.capacity
        AND app.authz_holds(mm.principal_id, 'support.work')
        AND (c.required_skill IS NULL OR c.required_skill = ANY (mm.skills))
      ORDER BY (c.language IS NOT NULL AND ('lang:' || c.language) = ANY (mm.skills)) DESC, load.n, mm.last_assigned_at NULLS FIRST
      LIMIT 1;
    IF FOUND THEN
      UPDATE app.support_case SET assigned_to = m WHERE tenant_id = t AND id = c.id AND assigned_to IS NULL;
      UPDATE app.support_queue_member SET last_assigned_at = now() WHERE tenant_id = t AND queue_id = c.queue_id AND principal_id = m;
      changed := changed + 1;
    END IF;
  END LOOP;

  INSERT INTO app.support_sweep (tenant_id, at) VALUES (t, now()) ON CONFLICT (tenant_id) DO UPDATE SET at = excluded.at;

  -- an erased customer's words do not stay behind in cases
  DELETE FROM app.case_draft d USING app.support_case k, app.customer_entity e
    WHERE d.tenant_id = t AND k.tenant_id = t AND k.id = d.case_id AND e.tenant_id = t AND e.id = k.customer_id AND e.state = 'erased';
  UPDATE app.support_case k SET subject = NULL FROM app.customer_entity e
    WHERE k.tenant_id = t AND e.tenant_id = t AND e.id = k.customer_id AND e.state = 'erased' AND k.subject IS NOT NULL
      AND k.state <> 'cancelled';
  UPDATE app.case_note n SET body = NULL FROM app.support_case k, app.customer_entity e
    WHERE n.tenant_id = t AND k.tenant_id = t AND k.id = n.case_id AND e.tenant_id = t AND e.id = k.customer_id
      AND e.state = 'erased' AND n.body IS NOT NULL;
  RETURN changed;
END
$$;

-- ---- row security and record triggers ------------------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['support_calendar', 'support_queue', 'support_queue_member', 'support_category', 'support_sla',
      'support_template', 'support_settings', 'support_config_change', 'support_counter', 'support_case', 'case_interaction',
      'case_operation', 'case_note', 'case_history', 'case_classification', 'case_escalation', 'case_resolution', 'case_link',
      'case_notification', 'intake_failure', 'case_request', 'case_mention', 'case_draft', 'support_sweep'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['support_calendar', 'support_queue', 'support_queue_member', 'support_category', 'support_sla',
      'support_template', 'support_settings', 'intake_failure'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (SELECT support.may_read())) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
  -- the numbering row is written by whoever creates a case, the runner included
  CREATE POLICY tenant_isolation ON app.support_counter TO mr_app
    USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
  -- the record of setup changes is for those who configure
  CREATE POLICY tenant_isolation ON app.support_config_change TO mr_app
    USING (tenant_id = app.current_tenant() AND app.current_principal() IS NOT NULL
           AND app.authz_holds(app.current_principal(), 'support.configure'))
    WITH CHECK (tenant_id = app.current_tenant());
  -- what belongs to a case is visible exactly when the case is
  FOREACH t IN ARRAY ARRAY['case_interaction', 'case_operation', 'case_history', 'case_classification', 'case_escalation',
      'case_resolution', 'case_link', 'case_request', 'case_mention'] LOOP
    EXECUTE format('CREATE POLICY case_visible ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND EXISTS (SELECT 1 FROM app.support_case c
             WHERE c.tenant_id = app.current_tenant() AND c.id = case_id))
      WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['support_calendar', 'support_queue', 'support_queue_member', 'support_category', 'support_sla',
      'support_template', 'support_settings'] LOOP
    EXECUTE format('CREATE TRIGGER a_config BEFORE INSERT OR UPDATE OR DELETE ON app.%I FOR EACH ROW
      EXECUTE FUNCTION support.config_guard()', t);
    EXECUTE format('CREATE TRIGGER config_after AFTER INSERT OR UPDATE OR DELETE ON app.%I FOR EACH ROW
      WHEN (pg_trigger_depth() < 2) EXECUTE FUNCTION support.config_after()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['case_interaction', 'case_operation', 'case_note', 'case_classification', 'case_link'] LOOP
    EXECUTE format('CREATE TRIGGER a_child BEFORE INSERT ON app.%I FOR EACH ROW EXECUTE FUNCTION support.child_guard()', t);
    EXECUTE format('CREATE TRIGGER child_after AFTER INSERT ON app.%I FOR EACH ROW EXECUTE FUNCTION support.child_after()', t);
  END LOOP;
END
$$;
CREATE POLICY case_visible ON app.support_case FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND support.may_see(queue_id));
CREATE POLICY case_insert ON app.support_case FOR INSERT TO mr_app WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY case_update ON app.support_case FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant() AND support.may_see(queue_id)) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY note_visible ON app.case_note TO mr_app
  USING (tenant_id = app.current_tenant()
         AND EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = app.current_tenant() AND c.id = case_id)
         AND (NOT restricted OR app.current_principal() IS NULL OR author = app.current_principal()
              OR app.authz_holds(app.current_principal(), 'support.manage')))
  WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY own_notifications ON app.case_notification TO mr_app
  USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR principal_id = app.current_principal()))
  WITH CHECK (tenant_id = app.current_tenant());

CREATE POLICY own_draft ON app.case_draft TO mr_app
  USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR principal_id = app.current_principal()))
  WITH CHECK (tenant_id = app.current_tenant() AND principal_id = app.current_principal()
              AND EXISTS (SELECT 1 FROM app.support_case c WHERE c.tenant_id = app.current_tenant() AND c.id = case_id));
CREATE POLICY tenant_isolation ON app.support_sweep TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant() AND app.current_principal() IS NULL);
CREATE TRIGGER a_request BEFORE INSERT OR UPDATE ON app.case_request FOR EACH ROW EXECUTE FUNCTION support.request_guard();
CREATE TRIGGER request_after AFTER INSERT OR UPDATE ON app.case_request FOR EACH ROW EXECUTE FUNCTION support.request_after();
CREATE TRIGGER a_mention BEFORE INSERT ON app.case_mention FOR EACH ROW EXECUTE FUNCTION support.mention_guard();
CREATE TRIGGER mention_after AFTER INSERT ON app.case_mention FOR EACH ROW EXECUTE FUNCTION support.mention_after();
CREATE TRIGGER note_fixed BEFORE UPDATE OR DELETE ON app.case_note FOR EACH ROW EXECUTE FUNCTION support.note_guard();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.case_history FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.case_classification FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.support_config_change FOR EACH ROW EXECUTE FUNCTION events.append_only();
CREATE TRIGGER a_escalation BEFORE INSERT OR UPDATE ON app.case_escalation FOR EACH ROW EXECUTE FUNCTION support.escalation_guard();
CREATE TRIGGER escalation_after AFTER INSERT OR UPDATE ON app.case_escalation FOR EACH ROW EXECUTE FUNCTION support.escalation_after();
CREATE TRIGGER a_resolution BEFORE INSERT OR UPDATE ON app.case_resolution FOR EACH ROW EXECUTE FUNCTION support.resolution_guard();
CREATE TRIGGER resolution_after AFTER INSERT OR UPDATE ON app.case_resolution FOR EACH ROW EXECUTE FUNCTION support.resolution_after();
INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('case.state_changed', 1, 'support', 'domain', 'internal', 'mr_app');

RESET ROLE;

-- app.operation belongs to the execution migration, so its triggers are attached by whoever applies this one
CREATE TRIGGER z_support_message BEFORE INSERT ON app.operation FOR EACH ROW
  WHEN (NEW.operation = 'support.message_send') EXECUTE FUNCTION support.message_guard();
CREATE TRIGGER z_support_link AFTER INSERT ON app.operation FOR EACH ROW
  WHEN (NEW.operation = 'support.message_send') EXECUTE FUNCTION support.message_link();

-- the message type: off until an operator switches it on, and each workspace sets its rule and destination as for any action
-- the migration has no operator session, so the two operator checks are off for this statement only
ALTER TABLE ai.operation_type DISABLE TRIGGER operator_write;
ALTER TABLE ai.operation_type DISABLE TRIGGER record_change;
INSERT INTO ai.operation_type (operation, fields, state, reason) VALUES
  ('support.message_send', '{
     "caseReference": {"kind": "reference", "required": true},
     "inReplyTo":     {"kind": "reference", "required": true},
     "message":       {"kind": "text",      "required": true, "max": 4000}}',
   'DISABLED', 'off until an operator enables it');
ALTER TABLE ai.operation_type ENABLE TRIGGER operator_write;
ALTER TABLE ai.operation_type ENABLE TRIGGER record_change;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA support TO mr_app;

GRANT SELECT, INSERT ON app.support_calendar, app.support_queue, app.support_queue_member, app.support_category, app.support_sla,
  app.support_template, app.support_settings TO mr_app;
GRANT UPDATE (name, timezone, hours, holidays) ON app.support_calendar TO mr_app;
GRANT UPDATE (name, restricted, calendar_id, assignment, capacity, required_skill, escalation_queue_id, active) ON app.support_queue TO mr_app;
GRANT UPDATE (skills, available, last_assigned_at), DELETE ON app.support_queue_member TO mr_app;
GRANT UPDATE (name, queue_id, impact, needs_verified_action, needs_approval, needs_customer_informed, needs_customer_confirmation, active)
  ON app.support_category TO mr_app;
GRANT UPDATE (first_response_minutes, resolution_minutes, warning_percent, pause_on_customer, pause_on_external) ON app.support_sla TO mr_app;
GRANT UPDATE (name, language, body, active) ON app.support_template TO mr_app;
GRANT UPDATE (auto_intake, reopen_days, default_queue_id) ON app.support_settings TO mr_app;
GRANT SELECT, INSERT ON app.support_config_change, app.case_history, app.case_classification, app.case_note TO mr_app;
GRANT UPDATE (body) ON app.case_note TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.support_counter TO mr_app;
GRANT SELECT, INSERT ON app.support_case, app.case_interaction, app.case_operation, app.case_link TO mr_app;
GRANT UPDATE (state, outcome, subject, customer_id, category_id, queue_id, assigned_to, impact, urgency, risk_flags, priority,
  priority_override, language, first_responded_at, warned_at, response_breached_at, resolution_breached_at, last_activity_at)
  ON app.support_case TO mr_app;
GRANT UPDATE (removed_at) ON app.case_link TO mr_app;
GRANT SELECT, INSERT ON app.case_escalation, app.case_resolution, app.case_notification TO mr_app;
GRANT UPDATE (state, note) ON app.case_escalation TO mr_app;
GRANT UPDATE (state, operation_id, informed_operation_id, confirmation_receipt_id) ON app.case_resolution TO mr_app;
GRANT UPDATE (read_at, dismissed_at) ON app.case_notification TO mr_app;
GRANT SELECT, INSERT ON app.case_request, app.case_mention TO mr_app;
GRANT UPDATE (state, answer) ON app.case_request TO mr_app;
GRANT SELECT, INSERT, DELETE, UPDATE (body, updated_at) ON app.case_draft TO mr_app;
GRANT SELECT, INSERT, UPDATE (at) ON app.support_sweep TO mr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.intake_failure TO mr_app;

-- the runner finds which workspaces have work, and reports totals
GRANT SELECT (tenant_id, auto_intake) ON app.support_settings TO mr_maintenance;
GRANT SELECT (tenant_id, state, assigned_to, response_breached_at, resolution_breached_at, created_at) ON app.support_case TO mr_maintenance;
GRANT SELECT (tenant_id, attempts) ON app.intake_failure TO mr_maintenance;
CREATE POLICY runner_read ON app.support_settings FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY runner_read ON app.support_case FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY runner_read ON app.intake_failure FOR SELECT TO mr_maintenance USING (true);
GRANT SELECT (tenant_id, at) ON app.support_sweep TO mr_maintenance;
CREATE POLICY runner_read ON app.support_sweep FOR SELECT TO mr_maintenance USING (true);

-- ---- evidence (Phase 19): the case's records reach the ledger, tied to the case by the correlation id ---------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
 ('support.history', 'workflow', 'system_record', '{seq}', NULL, NULL, 'at', '{case_id,kind,detail,actor}', '{}'),
 ('support.note', 'workflow', 'human_assertion', '{id}', NULL, NULL, 'at', '{case_id,restricted,author}', '{body}'),
 ('support.resolution', 'workflow', 'human_assertion', '{id}', NULL, NULL, NULL,
   '{case_id,category,state,operation_id,informed_operation_id,confirmation_receipt_id,proposed_by,decided_by}', '{summary}'),
 ('support.config', 'governance', 'human_assertion', '{seq}', NULL, NULL, 'at', '{table_name,operation,actor}', '{detail}'),
 ('support.request', 'workflow', 'human_assertion', '{id}', NULL, NULL, NULL,
   '{case_id,kind,state,assignee,from_owner,created_by}', '{detail,answer}');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON app.case_request FOR EACH ROW EXECUTE FUNCTION ledger.capture('support.request');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.case_history FOR EACH ROW EXECUTE FUNCTION ledger.capture('support.history');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.case_note FOR EACH ROW EXECUTE FUNCTION ledger.capture('support.note');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON app.case_resolution FOR EACH ROW EXECUTE FUNCTION ledger.capture('support.resolution');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.support_config_change FOR EACH ROW EXECUTE FUNCTION ledger.capture('support.config');
UPDATE ledger.producer p SET source = t.tgrelid::regclass FROM pg_catalog.pg_trigger t
  WHERE p.source IS NULL AND t.tgfoid = 'ledger.capture()'::regprocedure
    AND t.tgargs = convert_to(p.code, 'UTF8') || '\x00'::bytea;

COMMIT;
