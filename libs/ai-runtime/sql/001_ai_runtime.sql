-- migration: 001_ai_runtime
-- domain: BC-07 ai-runtime
-- purpose: model registry, prompts, routing, evaluations, tenant AI policy, tasks, attempts, budgets, proposals and the AI ledger
-- compatibility: expand
-- recovery: reversible: before any AI data exists, drop the tables, schema, triggers, permissions and subscription added here
-- tenant-impact: high
-- security-review: docs/engineering/ai-infrastructure threat model; independent review pending
-- dynamic-sql-reviewed: the loops over fixed table names in this file
-- Requires identity 003, events 001 and interaction 001. Registry tables are platform-wide and written only by an authenticated
-- operator. Everything about a tenant is in app.* under forced row security. No content of a customer message is stored here.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('ai.use',        'Ask for AI work on an interaction', false),
  ('ai.read',       'See AI tasks, usage, cost and the AI ledger', false),
  ('ai.review',     'Approve or reject AI proposals', false),
  ('ai.administer', 'Turn AI on, choose providers and budgets, approve high-risk proposals', true);
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'ai.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('support_agent', 'ai.use'), ('support_agent', 'ai.read'), ('support_agent', 'ai.review');

CREATE SCHEMA ai;
REVOKE ALL ON SCHEMA ai FROM PUBLIC;
GRANT USAGE ON SCHEMA ai TO mr_app, mr_platform;

CREATE FUNCTION ai.never_changed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$ BEGIN RAISE EXCEPTION '%: history is never removed or rewritten', TG_TABLE_NAME USING ERRCODE = '55000'; END $$;

-- ---- platform registry -------------------------------------------------------------------------------------------------------
CREATE TABLE ai.model (
  id                    text    PRIMARY KEY,
  provider              text    NOT NULL CHECK (provider IN ('openai', 'anthropic', 'gemini')),
  model_id              text    NOT NULL CHECK (model_id ~ '^[A-Za-z0-9._-]{3,80}$'),
  state                 text    NOT NULL DEFAULT 'CONFIGURED' CHECK (state IN
    ('DISCOVERED', 'CONFIGURED', 'EVALUATING', 'APPROVED', 'ACTIVE', 'DEGRADED', 'DISABLED', 'DEPRECATED', 'REVOKED')),
  capabilities          text[]  NOT NULL CHECK (capabilities <@ ARRAY['text', 'structured_output', 'tools']),
  max_output_tokens     integer NOT NULL CHECK (max_output_tokens BETWEEN 16 AND 128000),
  timeout_ms            integer NOT NULL CHECK (timeout_ms BETWEEN 1000 AND 120000),
  input_micros_per_mtok  bigint CHECK (input_micros_per_mtok >= 0),  -- millionths of a US dollar per million tokens
  output_micros_per_mtok bigint CHECK (output_micros_per_mtok >= 0),
  pricing_version       text    CHECK (length(pricing_version) BETWEEN 1 AND 40),
  retention_days        integer CHECK (retention_days >= 0), -- how long the provider keeps content under OUR contract; NULL is unknown
  region                text    CHECK (length(region) BETWEEN 2 AND 40),
  max_classification    text    NOT NULL DEFAULT 'personal' CHECK (max_classification IN ('public', 'personal', 'sensitive')),
  operator              uuid    NOT NULL,
  reason                text    NOT NULL CHECK (length(btrim(reason)) >= 10),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, model_id),
  CHECK (id = provider || ':' || model_id)
);

-- Prompts and routes are never edited: a change is a new version, and going back is writing an old value again.
CREATE TABLE ai.prompt (
  task       text        NOT NULL CHECK (task IN ('triage', 'reply_draft')),
  version    integer     NOT NULL CHECK (version >= 1),
  system     text        NOT NULL CHECK (length(system) BETWEEN 20 AND 8000),
  operator   uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task, version)
);
CREATE TABLE ai.route (
  task           text        NOT NULL,
  version        integer     NOT NULL CHECK (version >= 1),
  prompt_version integer     NOT NULL,
  models         text[]      NOT NULL CHECK (cardinality(models) BETWEEN 1 AND 5), -- in order of preference
  operator       uuid        NOT NULL,
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task, version),
  FOREIGN KEY (task, prompt_version) REFERENCES ai.prompt (task, version)
);
CREATE TABLE ai.evaluation (
  id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model           text        NOT NULL REFERENCES ai.model (id),
  task            text        NOT NULL,
  prompt_version  integer     NOT NULL,
  dataset_version text        NOT NULL,
  code_version    text        NOT NULL,
  samples         integer     NOT NULL CHECK (samples >= 1),
  metrics         jsonb       NOT NULL,
  passed          boolean     NOT NULL,
  operator        uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (task, prompt_version) REFERENCES ai.prompt (task, version)
);
CREATE TABLE ai.change (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  db_user    text        NOT NULL DEFAULT session_user,
  operator   uuid        NOT NULL,
  table_name text        NOT NULL,
  detail     jsonb       NOT NULL
);

CREATE FUNCTION ai.operator_write() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM events.authenticate_operator(NEW.operator);
  RETURN NEW;
END
$$;
CREATE FUNCTION ai.record_change() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO ai.change (operator, table_name, detail) VALUES (NEW.operator, TG_TABLE_NAME, to_jsonb(NEW) - 'system');
  RETURN NULL;
END
$$;
CREATE FUNCTION ai.model_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    IF NEW.state NOT IN ('DISCOVERED', 'CONFIGURED') THEN
      RAISE EXCEPTION 'model: a new model starts unapproved' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.provider <> OLD.provider OR NEW.model_id <> OLD.model_id THEN
    RAISE EXCEPTION 'model: another model is another row' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'REVOKED' THEN
    RAISE EXCEPTION 'model: revoked is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.state IN ('APPROVED', 'ACTIVE') AND (NEW.input_micros_per_mtok IS NULL OR NEW.output_micros_per_mtok IS NULL
       OR NEW.pricing_version IS NULL
       OR NOT EXISTS (SELECT 1 FROM ai.evaluation e WHERE e.model = NEW.id AND e.passed)) THEN
    RAISE EXCEPTION 'model: approval needs a price and a passed evaluation' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'ACTIVE' AND OLD.state NOT IN ('APPROVED', 'ACTIVE', 'DEGRADED') THEN
    RAISE EXCEPTION 'model: only an approved model can be activated' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER model_guard BEFORE INSERT OR UPDATE ON ai.model FOR EACH ROW EXECUTE FUNCTION ai.model_guard();
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['model', 'prompt', 'route', 'evaluation'] LOOP
    EXECUTE format('CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.%I FOR EACH ROW EXECUTE FUNCTION ai.operator_write()', t);
    EXECUTE format('CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.%I FOR EACH ROW EXECUTE FUNCTION ai.record_change()', t);
    EXECUTE format('CREATE TRIGGER never_removed BEFORE DELETE ON ai.%I FOR EACH ROW EXECUTE FUNCTION ai.never_changed()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['prompt', 'route', 'evaluation', 'change'] LOOP
    EXECUTE format('CREATE TRIGGER never_rewritten BEFORE UPDATE ON ai.%I FOR EACH ROW EXECUTE FUNCTION ai.never_changed()', t);
  END LOOP;
END $$;
CREATE TRIGGER never_removed BEFORE DELETE ON ai.change FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

GRANT SELECT ON ai.model, ai.prompt, ai.route, ai.evaluation TO mr_app, mr_platform;
GRANT INSERT, UPDATE ON ai.model TO mr_platform;
GRANT INSERT ON ai.prompt, ai.route, ai.evaluation, ai.change TO mr_platform;
GRANT SELECT ON ai.change TO mr_platform;

-- ---- tenant ------------------------------------------------------------------------------------------------------------------
-- No row means AI is off for the tenant.
CREATE TABLE app.ai_policy (
  tenant_id             uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  enabled               boolean     NOT NULL DEFAULT false,
  providers             text[]      NOT NULL DEFAULT '{}' CHECK (providers <@ ARRAY['openai', 'anthropic', 'gemini']),
  max_classification    text        NOT NULL DEFAULT 'personal' CHECK (max_classification IN ('public', 'personal', 'sensitive')),
  max_retention_days    integer     CHECK (max_retention_days >= 0), -- NULL: no restriction
  regions               text[]      NOT NULL DEFAULT '{}',           -- empty: no restriction
  monthly_budget_micros bigint      NOT NULL DEFAULT 0 CHECK (monthly_budget_micros >= 0),
  max_request_micros    bigint      NOT NULL DEFAULT 100000 CHECK (max_request_micros >= 0),
  max_concurrent        smallint    NOT NULL DEFAULT 2 CHECK (max_concurrent BETWEEN 1 AND 50),
  automatic_triage      boolean     NOT NULL DEFAULT false,
  version               integer     NOT NULL DEFAULT 1,
  updated_by            uuid,
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.ai_task (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  task           text        NOT NULL CHECK (task IN ('triage', 'reply_draft')),
  receipt_id     uuid        NOT NULL, -- owned by BC-03; referenced by id only
  status         text        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'denied')),
  outcome        text        CHECK (outcome ~ '^[a-z_]{1,40}$'),
  route_version  integer,
  prompt_version integer,
  routing        jsonb       NOT NULL DEFAULT '{}', -- why each model was or was not eligible
  requested_by   uuid,
  correlation_id uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, task, receipt_id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX ai_task_queue ON app.ai_task (tenant_id, status, created_at);

CREATE TABLE app.ai_attempt (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  task_id         uuid        NOT NULL,
  model           text        NOT NULL REFERENCES ai.model (id),
  reserved_micros bigint      NOT NULL CHECK (reserved_micros >= 0),
  cost_micros     bigint      CHECK (cost_micros >= 0), -- our calculation from reported or assumed usage, not the provider's bill
  input_tokens    integer     CHECK (input_tokens >= 0),
  output_tokens   integer     CHECK (output_tokens >= 0),
  estimated       boolean     NOT NULL DEFAULT false,
  outcome         text        CHECK (outcome ~ '^[a-z_]{1,40}$'), -- NULL while the request is in flight
  request_id      text        CHECK (length(request_id) <= 200),
  latency_ms      integer     CHECK (latency_ms >= 0),
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX ai_attempt_month ON app.ai_attempt (tenant_id, started_at);

CREATE TABLE app.ai_proposal (
  tenant_id     uuid        NOT NULL,
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  task_id       uuid        NOT NULL,
  receipt_id    uuid        NOT NULL,
  kind          text        NOT NULL CHECK (kind IN ('triage', 'reply_draft')),
  payload       jsonb       CHECK (octet_length(payload::text) <= 16000), -- NULL only after the message is erased
  has_payload   boolean     GENERATED ALWAYS AS (payload IS NOT NULL) STORED, -- lets erasure run without reading it
  risk          text        NOT NULL CHECK (risk IN ('normal', 'high')),
  risk_reasons  text[]      NOT NULL DEFAULT '{}',
  state         text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  reviewed_by   uuid,
  review_reason text        CHECK (length(btrim(review_reason)) >= 10),
  created_at    timestamptz NOT NULL DEFAULT now(),
  reviewed_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);

-- Append-only and chained: each row carries the digest of the one before it, per tenant.
CREATE TABLE app.ai_event (
  tenant_id uuid        NOT NULL,
  seq       bigint      GENERATED ALWAYS AS IDENTITY,
  at        timestamptz NOT NULL DEFAULT now(),
  type      text        NOT NULL,
  subject   uuid,
  actor     uuid,
  detail    jsonb       NOT NULL,
  prev_hash text        NOT NULL,
  hash      text        NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);

CREATE FUNCTION app.ai_event_hash(e app.ai_event) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT encode(sha256(convert_to(concat_ws('|', e.prev_hash, e.tenant_id::text, e.seq::text, extract(epoch FROM e.at)::text,
                                            e.type, e.subject::text, e.actor::text, e.detail::text), 'UTF8')), 'hex')
$$;
CREATE FUNCTION app.ai_event_seal() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'ledger: written only by the database itself' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_event:' || NEW.tenant_id::text, 0));
  NEW.at := clock_timestamp();
  NEW.actor := app.current_principal();
  NEW.prev_hash := coalesce((SELECT e.hash FROM app.ai_event e WHERE e.tenant_id = NEW.tenant_id ORDER BY e.seq DESC LIMIT 1), '');
  NEW.seq := nextval(pg_get_serial_sequence('app.ai_event', 'seq')); -- taken under the lock, so the chain follows seq order
  NEW.hash := app.ai_event_hash(NEW);
  RETURN NEW;
END
$$;
CREATE TRIGGER seal BEFORE INSERT ON app.ai_event FOR EACH ROW EXECUTE FUNCTION app.ai_event_seal();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON app.ai_event FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

-- The first row whose digest or link is wrong, or NULL when the current tenant's chain is intact.
CREATE FUNCTION app.ai_ledger_broken_at() RETURNS bigint LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  SELECT min(seq) FROM (
    SELECT e.seq, e.hash <> app.ai_event_hash(e) OR e.prev_hash <> coalesce(lag(e.hash) OVER (ORDER BY e.seq), '') AS bad
    FROM app.ai_event e WHERE e.tenant_id = app.current_tenant()) x
  WHERE bad
$$;

CREATE FUNCTION app.ai_record() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  n jsonb := to_jsonb(NEW);
BEGIN
  INSERT INTO app.ai_event (tenant_id, type, subject, detail, prev_hash, hash)
  VALUES (NEW.tenant_id, TG_ARGV[0], coalesce(n ->> 'id', n ->> 'tenant_id')::uuid,
          n - ARRAY['tenant_id', 'id', 'payload', 'has_payload'], '', '');
  RETURN NULL;
END
$$;

CREATE FUNCTION app.ai_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: the AI policy is changed by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.administer');
  NEW.updated_by := app.current_principal();
  NEW.updated_at := now();
  NEW.version := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE OLD.version + 1 END;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.ai_policy FOR EACH ROW EXECUTE FUNCTION app.ai_policy_guard();

CREATE FUNCTION app.ai_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: a task is run by the system' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      PERFORM app.require('ai.use');
    END IF;
    IF NEW.status <> 'queued' THEN
      RAISE EXCEPTION 'task: starts queued' USING ERRCODE = '55000';
    END IF;
    NEW.requested_by := app.current_principal();
  ELSIF NEW.tenant_id <> OLD.tenant_id OR NEW.task <> OLD.task OR NEW.receipt_id <> OLD.receipt_id
        OR OLD.status IN ('succeeded', 'failed', 'denied') THEN
    RAISE EXCEPTION 'task: a finished task is not reopened' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.ai_task FOR EACH ROW EXECUTE FUNCTION app.ai_task_guard();

-- The money and concurrency check. It holds a per-tenant lock, so concurrent requests cannot spend the same remainder.
CREATE FUNCTION app.ai_attempt_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  p     app.ai_policy;
  spent bigint;
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: model requests are made by the system' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.outcome IS NOT NULL OR NEW.tenant_id <> OLD.tenant_id OR NEW.task_id <> OLD.task_id OR NEW.model <> OLD.model
       OR NEW.reserved_micros <> OLD.reserved_micros OR NEW.started_at <> OLD.started_at THEN
      RAISE EXCEPTION 'attempt: settled once' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_budget:' || NEW.tenant_id::text, 0));
  SELECT * INTO p FROM app.ai_policy WHERE tenant_id = NEW.tenant_id;
  IF NOT coalesce(p.enabled, false) THEN
    RAISE EXCEPTION 'ai_disabled' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = NEW.model AND m.state = 'ACTIVE' AND m.provider = ANY (p.providers)) THEN
    RAISE EXCEPTION 'model_not_allowed' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce(sum(coalesce(a.cost_micros, a.reserved_micros)), 0) INTO spent FROM app.ai_attempt a
    WHERE a.tenant_id = NEW.tenant_id AND a.started_at >= date_trunc('month', now());
  IF NEW.reserved_micros > p.max_request_micros OR spent + NEW.reserved_micros > p.monthly_budget_micros THEN
    RAISE EXCEPTION 'budget_exceeded' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.ai_attempt a WHERE a.tenant_id = NEW.tenant_id AND a.outcome IS NULL
        AND a.started_at > now() - interval '5 minutes') >= p.max_concurrent THEN
    RAISE EXCEPTION 'concurrency_limit' USING ERRCODE = '55000';
  END IF;
  NEW.started_at := now();
  NEW.outcome := NULL;
  NEW.cost_micros := NULL;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_attempt_guard();

-- A proposal changes in two ways only: a person decides it once, or erasure of the message empties it.
CREATE FUNCTION app.ai_proposal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      RAISE EXCEPTION 'authorization denied: a proposal is written by the system' USING ERRCODE = '42501';
    END IF;
    IF NEW.state <> 'pending' OR NEW.payload IS NULL THEN
      RAISE EXCEPTION 'proposal: starts undecided' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.payload IS NULL AND OLD.payload IS NOT NULL AND pg_trigger_depth() >= 2 THEN
    RETURN NEW;
  END IF;
  IF OLD.state <> 'pending' OR NEW.state = 'pending' OR NEW.payload IS DISTINCT FROM OLD.payload OR NEW.risk <> OLD.risk
     OR NEW.risk_reasons <> OLD.risk_reasons OR NEW.task_id <> OLD.task_id OR NEW.receipt_id <> OLD.receipt_id THEN
    RAISE EXCEPTION 'proposal: decided once, and not rewritten' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a proposal is decided by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require(CASE WHEN OLD.risk = 'high' THEN 'ai.administer' ELSE 'ai.review' END);
  IF NEW.review_reason IS NULL THEN
    RAISE EXCEPTION 'proposal: give a reason' USING ERRCODE = '23514';
  END IF;
  NEW.reviewed_by := app.current_principal();
  NEW.reviewed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.ai_proposal FOR EACH ROW EXECUTE FUNCTION app.ai_proposal_guard();

CREATE TRIGGER record AFTER INSERT OR UPDATE ON app.ai_policy FOR EACH ROW EXECUTE FUNCTION app.ai_record('policy.changed');
CREATE TRIGGER record_new AFTER INSERT ON app.ai_task FOR EACH ROW EXECUTE FUNCTION app.ai_record('task.created');
CREATE TRIGGER record AFTER UPDATE ON app.ai_task FOR EACH ROW EXECUTE FUNCTION app.ai_record('task.changed');
CREATE TRIGGER record_new AFTER INSERT ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_record('request.started');
CREATE TRIGGER record AFTER UPDATE ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_record('request.finished');
CREATE TRIGGER record_new AFTER INSERT ON app.ai_proposal FOR EACH ROW EXECUTE FUNCTION app.ai_record('proposal.created');
CREATE TRIGGER record AFTER UPDATE OF state ON app.ai_proposal
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION app.ai_record('proposal.decided');

-- When a message is erased, what a model wrote about it goes too.
CREATE FUNCTION app.ai_proposal_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.ai_proposal SET payload = NULL WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id AND has_payload;
  RETURN NULL;
END
$$;
CREATE TRIGGER ai_proposal_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.ai_proposal_erased_with_content();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_policy', 'ai_task', 'ai_attempt', 'ai_proposal', 'ai_event'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY operator_erases ON app.ai_proposal TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.ai_proposal TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY queue_discovery ON app.ai_task FOR SELECT TO mr_maintenance USING (true);

GRANT SELECT, INSERT, UPDATE ON app.ai_policy, app.ai_task, app.ai_attempt, app.ai_proposal TO mr_app;
GRANT SELECT, INSERT ON app.ai_event TO mr_app;
GRANT USAGE ON SEQUENCE app.ai_event_seq_seq TO mr_app;
GRANT SELECT (tenant_id, receipt_id, has_payload), UPDATE (payload) ON app.ai_proposal TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, status, created_at, started_at) ON app.ai_task TO mr_maintenance;

INSERT INTO events.subscription (consumer, type) VALUES ('ai.enqueue', 'interaction.received');

COMMIT;
