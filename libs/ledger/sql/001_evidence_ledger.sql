-- migration: 001_evidence_ledger
-- domain: ledger
-- purpose: Phase 19. Evidence of consequential activity, captured by triggers in the transaction that made the change, then
--   numbered and hash-chained per workspace. Content is kept apart from the chain so that it can be erased without breaking it.
--   Checkpoints signed outside the database, typed annotations, reconciliation cases, holds, retention, access records.
-- compatibility: expand
-- recovery: forward-only: set ledger.producer.enabled to false to stop capture for one source (the gap is then reported by
--   reconciliation); nothing already recorded is removed
-- tenant-impact: high
-- security-review: Phase 19; independent review pending. Capture runs as mr_ledger (SECURITY DEFINER). mr_maintenance may read
--   ledger records of every workspace, to verify them, including suspended ones.
-- dynamic-sql-reviewed: policies, revokes and append-only triggers for the tables named in the statement
-- Requires every earlier migration it attaches to (events, execution 003, workflow 003, authorization 001, policy 004).
--   Applied as a superuser.

BEGIN;

CREATE ROLE mr_ledger NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE SCHEMA ledger;
REVOKE ALL ON SCHEMA ledger FROM PUBLIC;
GRANT USAGE ON SCHEMA ledger TO mr_app, mr_maintenance, mr_ledger;
GRANT USAGE ON SCHEMA app, app_verify TO mr_ledger;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app.current_principal(), app_verify.verify_active_tenant(text) TO mr_ledger;

-- ---- permissions ---------------------------------------------------------------------------------------------------------
INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('evidence.read',      'Read the workspace''s evidence and reconstruct what happened', true),
  ('evidence.export',    'Take evidence out of the platform', true),
  ('evidence.reconcile', 'Investigate discrepancies and annotate evidence', false),
  ('evidence.govern',    'Approve resolutions, set retention, hold and redact evidence', true);
INSERT INTO identity.role (name) VALUES ('evidence_auditor'), ('evidence_officer');
INSERT INTO identity.role_permission (role, permission)
  SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'evidence.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('evidence_auditor', 'evidence.read'), ('evidence_auditor', 'evidence.export'),
  ('evidence_officer', 'evidence.read'), ('evidence_officer', 'evidence.reconcile'), ('evidence_officer', 'evidence.govern');

-- ---- what is captured, from where ----------------------------------------------------------------------------------------
CREATE TABLE ledger.class (
  class       text PRIMARY KEY CHECK (class ~ '^[a-z_]{2,30}$'),
  sensitivity text NOT NULL CHECK (sensitivity IN ('internal', 'confidential', 'restricted'))
);
INSERT INTO ledger.class VALUES
  ('execution', 'confidential'), ('authorization', 'restricted'), ('approval', 'restricted'), ('policy', 'confidential'),
  ('workflow', 'internal'), ('ai', 'confidential'), ('access', 'restricted'), ('security', 'restricted'),
  ('governance', 'restricted');

-- A producer is a trigger on one table. Only the columns listed are recorded: "fields" as they are, "hashed" as a SHA-256 of
-- their text, so that free text and personal data are not copied.
CREATE TABLE ledger.producer (
  code             text PRIMARY KEY CHECK (code ~ '^[a-z_]+[.][a-z_]+$'),
  class            text NOT NULL REFERENCES ledger.class (class),
  authority        text NOT NULL CHECK (authority IN
    ('system_record', 'acknowledgement', 'provider_assertion', 'human_assertion', 'model_output', 'verified_outcome')),
  ref_columns      text[] NOT NULL,
  execution_column text,
  workflow_column  text,
  time_column      text,
  fields           text[] NOT NULL,
  hashed           text[] NOT NULL DEFAULT '{}',
  enabled          boolean NOT NULL DEFAULT true,
  source           regclass -- the one table this producer records; set from the triggers at the end of this file
);

INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
 ('operation.requested', 'execution', 'system_record', '{id}', 'id', 'workflow_run_id', 'created_at',
   '{operation,state,refusals,rule_version,approvals_required,payload_sha256,endpoint_sha256,requested_by,workflow_run_id,workflow_step,suggestion_id}', '{request_reason}'),
 ('operation.state', 'execution', 'system_record', '{id}', 'id', 'workflow_run_id', NULL,
   '{operation,state,refusals,attempts,outcome_code,provider_status,evidence_level,contradicted,reconciled_by}', '{reconciliation}'),
 ('operation.dispatch', 'execution', 'system_record', '{operation_id,attempt}', 'operation_id', NULL, 'started_at', '{attempt}', '{}'),
 ('operation.answer', 'execution', 'acknowledgement', '{operation_id,attempt}', 'operation_id', NULL, 'finished_at',
   '{attempt,state,outcome_code,provider_status}', '{}'),
 ('operation.approval', 'approval', 'human_assertion', '{seq}', 'operation_id', NULL, 'created_at', '{decision,decided_by}', '{reason}'),
 ('operation.rulecheck', 'policy', 'system_record', '{id}', 'operation_id', NULL, 'created_at', '{stage,effect,refusals,rule_version}', '{}'),
 ('operation.attestation', 'execution', 'human_assertion', '{seq}', 'operation_id', NULL, 'created_at', '{verdict,verified_by}', '{evidence}'),
 ('operation.provider', 'execution', 'provider_assertion', '{seq}', 'operation_id', NULL, 'at', '{source,result,reference}', '{}'),
 ('operation.callback', 'execution', 'provider_assertion', '{operation,message_id}', 'operation_id', NULL, 'received_at',
   '{operation,result,reference}', '{message_id}'),
 ('reply.state', 'execution', 'system_record', '{id}', 'id', NULL, NULL,
   '{kind,state,refusals,policy_version,requested_by,receipt_id,connection_id,outcome_code,provider_status}', '{request_reason,reconciliation}'),
 ('reply.approval', 'approval', 'human_assertion', '{seq}', 'action_id', NULL, 'created_at', '{decision,policy_version,decided_by,expires_at}', '{reason}'),
 ('reply.rulecheck', 'policy', 'system_record', '{id}', 'action_id', NULL, 'created_at', '{stage,effect,refusals,policy_version}', '{}'),
 ('authorization.decision', 'authorization', 'system_record', '{id}', 'resource_id', NULL, 'evaluated_at',
   '{principal_id,principal_kind,on_behalf_of,operation,resource_type,resource_id,fingerprint,business_decision_id,outcome,reasons,risk_level,required_approvals,require_mfa,mfa,rule_version,engine_version,expires_at}', '{}'),
 ('authorization.request', 'authorization', 'system_record', '{id}', NULL, NULL, 'created_at',
   '{decision_id,requester,fingerprint,required,state,expires_at}', '{reason}'),
 ('authorization.vote', 'approval', 'human_assertion', '{seq}', NULL, NULL, 'created_at', '{request_id,decision,decided_by,mfa,fingerprint}', '{reason}'),
 ('authorization.grant', 'authorization', 'system_record', '{id}', 'resource_id', NULL, NULL,
   '{decision_id,principal_id,operation,resource_type,resource_id,fingerprint,audience,expires_at,consumed_at,consumed_for,revoked_at}', '{revoked_reason}'),
 ('policy.decision', 'policy', 'system_record', '{id}', NULL, NULL, 'evaluated_at',
   '{decision_type,subject_type,subject_id,outcome,reason_codes,conditions,policies,engine_version,fingerprint,requested_by}', '{context,facts,trace}'),
 ('workflow.run', 'workflow', 'system_record', '{id}', NULL, 'id', NULL,
   '{name,version,state,current_step,outcome_code,started_by,subject_id,compensates}', '{reason,payload,steps}'),
 ('workflow.history', 'workflow', 'system_record', '{seq}', NULL, 'run_id', 'at', '{step,state,code}', '{}'),
 ('workflow.approval', 'approval', 'human_assertion', '{seq}', NULL, 'run_id', 'created_at', '{step,decision,decided_by}', '{reason}'),
 ('workflow.task', 'workflow', 'human_assertion', '{id}', NULL, 'run_id', NULL, '{step,item,state,outcome,claimed_by,completed_by}', '{title,note}'),
 ('workflow.signal', 'workflow', 'human_assertion', '{id}', NULL, 'run_id', 'received_at', '{name,sent_by}', '{note}'),
 ('ai.task', 'ai', 'system_record', '{id}', NULL, NULL, NULL, '{task,status,outcome,route_version,prompt_version,receipt_id,requested_by}', '{}'),
 ('ai.invocation', 'ai', 'model_output', '{id}', NULL, NULL, NULL,
   '{task_id,model,outcome,request_id,route_version,prompt_version,pricing_version,input_tokens,output_tokens}', '{}'),
 ('agent.run', 'ai', 'system_record', '{task_id}', NULL, NULL, NULL, '{agent,agent_version,state,receipt_id,requested_by}', '{reason}'),
 ('agent.tool', 'ai', 'system_record', '{task_id,step}', NULL, NULL, NULL, '{step,tool,tool_version,outcome}', '{reason}'),
 ('access.customer', 'access', 'system_record', '{id}', NULL, NULL, 'at', '{customer_id,principal_id,purpose,categories,sensitive}', '{}'),
 ('access.content', 'access', 'system_record', '{id}', NULL, NULL, 'at', '{receipt_id,principal_id}', '{}'),
 ('security.event', 'security', 'system_record', '{id}', NULL, NULL, 'occurred_at',
   '{event_type,actor_principal,subject_membership,on_behalf_of}', '{detail}'),
 ('security.admin_change', 'security', 'system_record', '{id}', NULL, NULL, 'at', '{table_name,operation,row_id,db_user}', '{detail}'),
 -- the ledger's own records are evidence too
 ('ledger.annotation', 'governance', 'human_assertion', '{id}', NULL, NULL, 'at', '{target_id,kind,related_id,statement,made_by}', '{}'),
 ('ledger.discrepancy', 'governance', 'system_record', '{id}', 'execution_id', NULL, NULL,
   '{kind,subject_ref,state,method,resolution,proposed_by,resolved_by}', '{}'),
 ('ledger.hold', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
   '{execution_id,class,authority,reason,placed_by,released_by,release_reason}', '{}'),
 ('ledger.retention', 'governance', 'human_assertion', '{id}', NULL, NULL, 'at', '{class,days,reason,set_by}', '{}'),
 ('ledger.erasure', 'governance', 'system_record', '{evidence_id}', NULL, NULL, 'at', '{evidence_id,basis,reason,erased_by}', '{}'),
 ('ledger.access', 'access', 'system_record', '{id}', 'execution_id', NULL, 'at', '{kind,subject_ref,purpose,principal_id}', '{}'),
 ('ledger.export', 'access', 'system_record', '{id}', 'execution_id', NULL, 'at', '{purpose,records,package_sha256,principal_id}', '{}');

-- ---- intake: written with the change, not yet numbered -------------------------------------------------------------------
CREATE TABLE ledger.intake (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  producer       text NOT NULL REFERENCES ledger.producer (code),
  source_ref     text NOT NULL,
  subject_state  text,
  execution_id   uuid,
  workflow_id    uuid,
  correlation_id uuid,
  actor          uuid,
  db_user        text NOT NULL,
  authority      text NOT NULL,
  occurred_at    timestamptz NOT NULL,
  captured_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload        text NOT NULL CHECK (octet_length(payload) <= 16384)
);
CREATE INDEX intake_order ON ledger.intake (tenant_id, id);

-- ---- the ledger ----------------------------------------------------------------------------------------------------------
CREATE TABLE ledger.evidence (
  tenant_id      uuid NOT NULL,
  seq            bigint NOT NULL CHECK (seq > 0),
  id             uuid NOT NULL UNIQUE,
  producer       text NOT NULL REFERENCES ledger.producer (code),
  class          text NOT NULL REFERENCES ledger.class (class),
  authority      text NOT NULL,
  source_ref     text NOT NULL,
  subject_state  text,
  execution_id   uuid,
  workflow_id    uuid,
  correlation_id uuid,
  actor          uuid,
  db_user        text NOT NULL,
  occurred_at    timestamptz NOT NULL, -- the source's time
  captured_at    timestamptz NOT NULL, -- when the database received it
  sealed_at      timestamptz NOT NULL, -- when it entered the chain
  payload_sha256 text NOT NULL,
  canon          smallint NOT NULL DEFAULT 1 CHECK (canon = 1),
  record_sha256  text NOT NULL,
  chain_sha256   text NOT NULL,
  PRIMARY KEY (tenant_id, seq)
);
CREATE INDEX evidence_execution ON ledger.evidence (tenant_id, execution_id, seq) WHERE execution_id IS NOT NULL;
CREATE INDEX evidence_workflow ON ledger.evidence (tenant_id, workflow_id, seq) WHERE workflow_id IS NOT NULL;
CREATE INDEX evidence_correlation ON ledger.evidence (tenant_id, correlation_id, seq) WHERE correlation_id IS NOT NULL;
CREATE INDEX evidence_source ON ledger.evidence (tenant_id, source_ref);

CREATE TABLE ledger.payload ( -- the content, erasable; the digest in the chain stays
  tenant_id   uuid NOT NULL,
  evidence_id uuid PRIMARY KEY REFERENCES ledger.evidence (id),
  body        text NOT NULL
);
CREATE TABLE ledger.head (
  tenant_id    uuid PRIMARY KEY,
  seq          bigint NOT NULL,
  chain_sha256 text NOT NULL
);
CREATE TABLE ledger.checkpoint (
  tenant_id    uuid NOT NULL,
  seq          bigint NOT NULL,
  chain_sha256 text NOT NULL,
  key_id       text NOT NULL CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  signature    text NOT NULL CHECK (length(signature) <= 8000), -- base64; an ML-DSA-87 signature is about 6200 characters
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);
CREATE TABLE ledger.verification (
  tenant_id uuid NOT NULL,
  id        uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  checked   bigint NOT NULL,
  ok        boolean NOT NULL,
  findings  jsonb NOT NULL DEFAULT '[]' CHECK (pg_column_size(findings) <= 16384),
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_latest ON ledger.verification (tenant_id, at DESC);

-- ---- what people add: annotations, cases, holds, retention, erasure, access, export --------------------------------------
CREATE TABLE ledger.annotation (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  target_id  uuid NOT NULL REFERENCES ledger.evidence (id),
  kind       text NOT NULL CHECK (kind IN ('note', 'corrects', 'contradicts', 'supports', 'supersedes', 'reconciles', 'compensates')),
  related_id uuid REFERENCES ledger.evidence (id),
  statement  text NOT NULL CHECK (char_length(statement) BETWEEN 20 AND 1000),
  made_by    uuid NOT NULL,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ledger.discrepancy (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('missing_evidence', 'missing_approval', 'missing_verification', 'contradicted_outcome',
    'unresolved_outcome', 'intake_backlog', 'integrity_failure', 'reported')),
  subject_ref  text NOT NULL CHECK (char_length(subject_ref) BETWEEN 1 AND 200),
  execution_id uuid,
  state        text NOT NULL DEFAULT 'detected'
    CHECK (state IN ('detected', 'investigating', 'escalated', 'proposed', 'resolved', 'unresolved', 'closed')),
  method       text CHECK (char_length(method) BETWEEN 3 AND 200),
  resolution   text CHECK (char_length(resolution) BETWEEN 20 AND 1000),
  proposed_by  uuid,
  resolved_by  uuid,
  detected_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX case_open ON ledger.discrepancy (tenant_id, kind, subject_ref) WHERE state <> 'closed';

CREATE TABLE ledger.hold (
  tenant_id      uuid NOT NULL,
  id             uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  execution_id   uuid, -- neither set: everything in the workspace
  class          text REFERENCES ledger.class (class),
  authority      text NOT NULL CHECK (char_length(authority) BETWEEN 3 AND 200),
  reason         text NOT NULL CHECK (char_length(reason) BETWEEN 20 AND 1000),
  placed_by      uuid NOT NULL,
  placed_at      timestamptz NOT NULL DEFAULT now(),
  released_by    uuid,
  released_at    timestamptz,
  release_reason text CHECK (char_length(release_reason) BETWEEN 20 AND 1000)
);
CREATE TABLE ledger.retention ( -- the newest row per class applies; none means keep
  tenant_id uuid NOT NULL,
  id        uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  class     text NOT NULL REFERENCES ledger.class (class),
  days      integer CHECK (days BETWEEN 30 AND 36500),
  reason    text NOT NULL CHECK (char_length(reason) BETWEEN 20 AND 1000),
  set_by    uuid NOT NULL,
  at        timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE ledger.erasure (
  tenant_id   uuid NOT NULL,
  evidence_id uuid NOT NULL PRIMARY KEY REFERENCES ledger.evidence (id),
  basis       text NOT NULL CHECK (basis IN ('retention', 'redaction')),
  reason      text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  erased_by   uuid,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ledger.access (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('reconstruction', 'record')),
  subject_ref  text NOT NULL CHECK (char_length(subject_ref) BETWEEN 1 AND 200),
  execution_id uuid,
  purpose      text NOT NULL CHECK (char_length(purpose) BETWEEN 10 AND 500),
  principal_id uuid NOT NULL,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ledger.export (
  tenant_id      uuid NOT NULL,
  id             uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  execution_id   uuid,
  purpose        text NOT NULL CHECK (char_length(purpose) BETWEEN 10 AND 500),
  records        integer NOT NULL CHECK (records BETWEEN 0 AND 5000),
  package_sha256 text NOT NULL CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  principal_id   uuid NOT NULL,
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ledger.installed (at timestamptz NOT NULL);
INSERT INTO ledger.installed VALUES (now()); -- nothing before this was captured, and nothing is made up for it

-- ---- capture -------------------------------------------------------------------------------------------------------------
CREATE FUNCTION ledger.capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  p     ledger.producer;
  r     jsonb := to_jsonb(NEW);
  body  jsonb := '{}';
  k     text;
  who   uuid;
  run   uuid;
  exec  uuid;
  level text := r ->> 'evidence_level';
  uuid_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  SELECT * INTO p FROM ledger.producer x WHERE x.code = TG_ARGV[0];
  IF NOT FOUND THEN
    RAISE EXCEPTION 'evidence: producer % is not registered', TG_ARGV[0] USING ERRCODE = '55000';
  END IF;
  -- a producer is one table: the same trigger attached to any other table (a temporary one, say) would forge evidence
  IF p.source IS DISTINCT FROM TG_RELID::regclass THEN
    RAISE EXCEPTION 'evidence: % is not the source of producer %', TG_RELID::regclass, p.code USING ERRCODE = '42501';
  END IF;
  IF NOT p.enabled THEN
    RETURN NULL;
  END IF;
  FOREACH k IN ARRAY p.fields LOOP
    IF r ->> k IS NOT NULL THEN body := body || jsonb_build_object(k, r -> k); END IF;
  END LOOP;
  FOREACH k IN ARRAY p.hashed LOOP
    IF r ->> k IS NOT NULL THEN
      body := body || jsonb_build_object(k || '_sha256', encode(sha256(convert_to(r ->> k, 'UTF8')), 'hex'));
    END IF;
  END LOOP;
  BEGIN
    who := app.current_principal();
  EXCEPTION WHEN OTHERS THEN
    who := NULL; -- an operator or a runner: db_user says which database login wrote
  END;
  IF p.workflow_column IS NOT NULL AND r ->> p.workflow_column ~ uuid_shape THEN
    run := (r ->> p.workflow_column)::uuid;
  END IF;
  IF p.execution_column IS NOT NULL AND r ->> p.execution_column ~ uuid_shape
     AND coalesce(r ->> 'resource_type', 'action') = 'action' THEN
    exec := (r ->> p.execution_column)::uuid;
  END IF;
  INSERT INTO ledger.intake (tenant_id, producer, source_ref, subject_state, execution_id, workflow_id, correlation_id, actor,
                             db_user, authority, occurred_at, payload)
  VALUES (
    -- records with no workspace (platform changes) have their own chain, which no workspace can read
    coalesce((r ->> 'tenant_id')::uuid, '00000000-0000-0000-0000-000000000000'),
    p.code,
    left((SELECT string_agg(coalesce(r ->> c, ''), '/' ORDER BY n) FROM unnest(p.ref_columns) WITH ORDINALITY AS u (c, n)), 200),
    left(coalesce(r ->> 'state', r ->> 'status', r ->> 'outcome', r ->> 'decision', r ->> 'result', r ->> 'verdict'), 40),
    exec, run,
    coalesce(CASE WHEN r ->> 'correlation_id' ~ uuid_shape THEN (r ->> 'correlation_id')::uuid END, run, exec),
    who, session_user,
    CASE WHEN level = 'verified' THEN 'verified_outcome' WHEN level = 'attested' THEN 'human_assertion'
         WHEN level = 'acknowledged' THEN 'acknowledgement' ELSE p.authority END,
    CASE WHEN TG_OP = 'INSERT' AND p.time_column IS NOT NULL THEN coalesce((r ->> p.time_column)::timestamptz, now()) ELSE clock_timestamp() END,
    body::text);
  RETURN NULL;
END
$$;

-- ---- sealing: the only way into the chain. It takes nothing from its caller but which workspace and how many. ------------
CREATE FUNCTION ledger.canonical(p_parts text[]) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT string_agg(CASE WHEN v IS NULL THEN '~' ELSE octet_length(v)::text || ':' || v END, '' ORDER BY n)
  FROM unnest(p_parts) WITH ORDINALITY AS u (v, n)
$$;
CREATE FUNCTION ledger.micros(p_at timestamptz) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT (extract(epoch FROM p_at) * 1000000)::bigint::text
$$;
CREATE FUNCTION ledger.digest(p_text text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT encode(sha256(convert_to(p_text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION ledger.seal(p_tenant uuid, p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  i        ledger.intake;
  s        bigint;
  chain    text;
  class_of text;
  new_id   uuid;
  sealed   timestamptz;
  body_sum text;
  rec      text;
  done     integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ledger:' || p_tenant::text, 0)); -- one writer per chain: no forks
  SELECT h.seq, h.chain_sha256 INTO s, chain FROM ledger.head h WHERE h.tenant_id = p_tenant;
  IF NOT FOUND THEN
    s := 0;
    chain := repeat('0', 64);
  END IF;
  FOR i IN SELECT * FROM ledger.intake x WHERE x.tenant_id = p_tenant ORDER BY x.id LIMIT least(greatest(p_limit, 0), 1000) LOOP
    s := s + 1;
    new_id := gen_random_uuid();
    sealed := clock_timestamp();
    body_sum := ledger.digest(i.payload);
    SELECT p.class INTO class_of FROM ledger.producer p WHERE p.code = i.producer;
    rec := ledger.digest(ledger.canonical(ARRAY['mr1', new_id::text, i.tenant_id::text, s::text, i.producer, class_of, i.authority,
      i.source_ref, i.subject_state, i.execution_id::text, i.workflow_id::text, i.correlation_id::text, i.actor::text, i.db_user,
      ledger.micros(i.occurred_at), ledger.micros(i.captured_at), ledger.micros(sealed), body_sum]));
    chain := ledger.digest(ledger.canonical(ARRAY['mr1c', chain, rec]));
    INSERT INTO ledger.evidence (tenant_id, seq, id, producer, class, authority, source_ref, subject_state, execution_id, workflow_id,
      correlation_id, actor, db_user, occurred_at, captured_at, sealed_at, payload_sha256, record_sha256, chain_sha256)
    VALUES (i.tenant_id, s, new_id, i.producer, class_of, i.authority, i.source_ref, i.subject_state, i.execution_id, i.workflow_id,
      i.correlation_id, i.actor, i.db_user, i.occurred_at, i.captured_at, sealed, body_sum, rec, chain);
    INSERT INTO ledger.payload VALUES (i.tenant_id, new_id, i.payload);
    DELETE FROM ledger.intake x WHERE x.id = i.id;
    done := done + 1;
  END LOOP;
  IF done > 0 THEN
    INSERT INTO ledger.head VALUES (p_tenant, s, chain)
    ON CONFLICT (tenant_id) DO UPDATE SET seq = excluded.seq, chain_sha256 = excluded.chain_sha256;
  END IF;
  RETURN done;
END
$$;

-- ---- guards --------------------------------------------------------------------------------------------------------------
CREATE FUNCTION ledger.append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'evidence: % records are never changed or removed', TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;

CREATE FUNCTION ledger.payload_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM ledger.erasure e WHERE e.evidence_id = OLD.evidence_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'evidence: content is changed only by a recorded erasure' USING ERRCODE = '55000';
END
$$;

CREATE FUNCTION ledger.checkpoint_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  NEW.at := now();
  IF NOT EXISTS (SELECT 1 FROM ledger.evidence e WHERE e.tenant_id = NEW.tenant_id AND e.seq = NEW.seq AND e.chain_sha256 = NEW.chain_sha256) THEN
    RAISE EXCEPTION 'evidence: a checkpoint must name a record that is in the chain' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

-- Runs as the writer, so that row security decides which records exist and who holds which permission.
CREATE FUNCTION ledger.person_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who    uuid := app.current_principal();
  target ledger.evidence;
  keep   integer;
BEGIN
  IF TG_TABLE_NAME = 'annotation' THEN
    PERFORM app.require('evidence.reconcile');
    NEW.made_by := who;
    NEW.at := now();
    IF NOT EXISTS (SELECT 1 FROM ledger.evidence e WHERE e.id = NEW.target_id)
       OR (NEW.related_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ledger.evidence e WHERE e.id = NEW.related_id)) THEN
      RAISE EXCEPTION 'no such evidence' USING ERRCODE = '55000';
    END IF;
  ELSIF TG_TABLE_NAME = 'hold' THEN
    PERFORM app.require('evidence.govern');
    IF TG_OP = 'INSERT' THEN
      NEW.placed_by := who;
      NEW.placed_at := now();
      NEW.released_by := NULL;
      NEW.released_at := NULL;
      NEW.release_reason := NULL;
    ELSE
      IF OLD.released_at IS NOT NULL OR NEW.release_reason IS NULL
         OR (NEW.execution_id, NEW.class, NEW.authority, NEW.reason, NEW.placed_by, NEW.placed_at)
            IS DISTINCT FROM (OLD.execution_id, OLD.class, OLD.authority, OLD.reason, OLD.placed_by, OLD.placed_at) THEN
        RAISE EXCEPTION 'evidence: a hold is only released, once, with a reason' USING ERRCODE = '55000';
      END IF;
      NEW.released_by := who;
      NEW.released_at := now();
    END IF;
  ELSIF TG_TABLE_NAME = 'retention' THEN
    PERFORM app.require('evidence.govern');
    NEW.set_by := who;
    NEW.at := clock_timestamp();
  ELSIF TG_TABLE_NAME = 'erasure' THEN
    SELECT * INTO target FROM ledger.evidence e WHERE e.id = NEW.evidence_id AND e.tenant_id = NEW.tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no such evidence' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM ledger.hold h WHERE h.tenant_id = NEW.tenant_id AND h.released_at IS NULL
               AND (h.execution_id IS NULL OR h.execution_id = target.execution_id) AND (h.class IS NULL OR h.class = target.class)) THEN
      RAISE EXCEPTION 'evidence: it is under a hold' USING ERRCODE = '55000';
    END IF;
    IF NEW.basis = 'redaction' THEN
      PERFORM app.require('evidence.govern');
      NEW.erased_by := who;
    ELSE
      PERFORM app.require('evidence.govern'); -- destroying it is the same act whether or not it is due
      SELECT r.days INTO keep FROM ledger.retention r WHERE r.tenant_id = NEW.tenant_id AND r.class = target.class ORDER BY r.at DESC LIMIT 1;
      IF keep IS NULL OR target.sealed_at > now() - make_interval(days => keep) THEN
        RAISE EXCEPTION 'evidence: its retention period has not ended' USING ERRCODE = '55000';
      END IF;
      NEW.erased_by := who;
    END IF;
    NEW.at := now();
  ELSIF TG_TABLE_NAME = 'access' THEN
    PERFORM app.require('evidence.read');
    NEW.principal_id := who;
    NEW.at := now();
  ELSIF TG_TABLE_NAME = 'export' THEN
    PERFORM app.require('evidence.export');
    NEW.principal_id := who;
    NEW.at := now();
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION ledger.erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  DELETE FROM ledger.payload p WHERE p.evidence_id = NEW.evidence_id AND p.tenant_id = NEW.tenant_id;
  RETURN NULL;
END
$$;

CREATE FUNCTION ledger.discrepancy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NOT NULL THEN
      PERFORM app.require('evidence.reconcile');
    END IF;
    NEW.state := 'detected';
    NEW.method := NULL;
    NEW.resolution := NULL;
    NEW.proposed_by := NULL;
    NEW.resolved_by := NULL;
    NEW.detected_at := now();
    RETURN NEW;
  END IF;
  PERFORM app.require('evidence.reconcile');
  IF (NEW.kind, NEW.subject_ref, NEW.execution_id, NEW.detected_at) IS DISTINCT FROM (OLD.kind, OLD.subject_ref, OLD.execution_id, OLD.detected_at)
     OR NOT (CASE OLD.state
       WHEN 'detected' THEN NEW.state IN ('investigating', 'escalated')
       WHEN 'investigating' THEN NEW.state IN ('proposed', 'unresolved', 'escalated')
       WHEN 'escalated' THEN NEW.state IN ('investigating', 'unresolved')
       WHEN 'proposed' THEN NEW.state IN ('resolved', 'investigating')
       WHEN 'resolved' THEN NEW.state = 'closed'
       WHEN 'unresolved' THEN NEW.state IN ('investigating', 'closed')
       ELSE false END) THEN
    RAISE EXCEPTION 'evidence: a % case cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'proposed' THEN
    IF NEW.method IS NULL OR NEW.resolution IS NULL THEN
      RAISE EXCEPTION 'evidence: a proposal says how it was established and what was found' USING ERRCODE = '55000';
    END IF;
    NEW.proposed_by := who;
    NEW.resolved_by := NULL;
  ELSIF NEW.state = 'resolved' THEN
    PERFORM app.require('evidence.govern');
    IF who = OLD.proposed_by THEN
      RAISE EXCEPTION 'evidence: someone else approves the resolution' USING ERRCODE = '55000';
    END IF;
    NEW.method := OLD.method;
    NEW.resolution := OLD.resolution;
    NEW.proposed_by := OLD.proposed_by;
    NEW.resolved_by := who;
  ELSE
    NEW.method := OLD.method;
    NEW.resolution := OLD.resolution;
    NEW.proposed_by := OLD.proposed_by;
    NEW.resolved_by := OLD.resolved_by;
  END IF;
  RETURN NEW;
END
$$;

-- ---- reconciliation: finds gaps, opens cases, changes nothing else. Runs as the caller, inside one workspace. ------------
CREATE FUNCTION ledger.detect() RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  opened integer;
BEGIN
  WITH found (kind, subject_ref, execution_id) AS (
    SELECT 'missing_evidence', o.id::text || ':' || o.state, o.id FROM app.operation o, ledger.installed i
      WHERE o.created_at > i.at
        AND NOT EXISTS (SELECT 1 FROM ledger.evidence e WHERE e.tenant_id = o.tenant_id AND e.execution_id = o.id
                        AND e.producer IN ('operation.requested', 'operation.state') AND e.subject_state = o.state)
        AND NOT EXISTS (SELECT 1 FROM ledger.intake q WHERE q.tenant_id = o.tenant_id AND q.execution_id = o.id
                        AND q.producer IN ('operation.requested', 'operation.state') AND q.subject_state = o.state)
    UNION ALL
    SELECT 'missing_approval', o.id::text, o.id FROM app.operation o
      WHERE o.attempts > 0 AND o.approvals_required > (SELECT count(DISTINCT a.decided_by) FROM app.operation_approval a
        WHERE a.tenant_id = o.tenant_id AND a.operation_id = o.id AND a.decision = 'approved')
    UNION ALL
    SELECT 'missing_verification', o.id::text, o.id FROM app.operation o
      WHERE (o.evidence_level = 'verified' AND NOT EXISTS (SELECT 1 FROM app.operation_evidence v
               WHERE v.tenant_id = o.tenant_id AND v.operation_id = o.id))
    UNION ALL
    SELECT 'contradicted_outcome', o.id::text, o.id FROM app.operation o WHERE o.contradicted
    UNION ALL
    SELECT 'unresolved_outcome', o.id::text, o.id FROM app.operation o WHERE o.state = 'unknown' AND o.finished_at < now() - interval '1 day'
    UNION ALL
    SELECT 'intake_backlog', 'intake', NULL::uuid WHERE EXISTS (SELECT 1 FROM ledger.intake q WHERE q.captured_at < now() - interval '15 minutes')
    UNION ALL
    SELECT 'integrity_failure', 'chain', NULL::uuid FROM
      (SELECT x.ok FROM ledger.verification x ORDER BY x.at DESC LIMIT 1) v WHERE NOT v.ok
  ), made AS (
    INSERT INTO ledger.discrepancy (tenant_id, kind, subject_ref, execution_id)
    SELECT app.current_tenant(), f.kind, f.subject_ref, f.execution_id FROM found f
    -- a finding about one record that was looked at and closed is not opened again; a condition that recurs is
    WHERE NOT EXISTS (SELECT 1 FROM ledger.discrepancy c WHERE c.kind = f.kind AND c.subject_ref = f.subject_ref
      AND (c.state <> 'closed' OR f.kind NOT IN ('integrity_failure', 'intake_backlog')))
    ON CONFLICT DO NOTHING RETURNING 1
  )
  SELECT count(*) INTO opened FROM made;
  RETURN opened;
END
$$;

-- ---- who may read --------------------------------------------------------------------------------------------------------
-- A person needs evidence.read. A runner has a workspace but no person.
CREATE FUNCTION ledger.may_read() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), 'evidence.read')
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['intake', 'evidence', 'payload', 'head', 'checkpoint', 'verification', 'annotation', 'discrepancy', 'hold',
                           'retention', 'erasure', 'access', 'export'] LOOP
    EXECUTE format('ALTER TABLE ledger.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE ledger.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON ledger.%I FROM PUBLIC', t);
    EXECUTE format('CREATE POLICY ledger_internal ON ledger.%I TO mr_ledger USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON ledger.%I FOR EACH STATEMENT EXECUTE FUNCTION ledger.append_only()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['evidence', 'payload', 'checkpoint', 'verification', 'annotation', 'discrepancy', 'hold', 'retention', 'erasure',
                           'access', 'export'] LOOP
    EXECUTE format('CREATE POLICY tenant_read ON ledger.%I FOR SELECT TO mr_app
      USING (tenant_id = app.current_tenant() AND (SELECT ledger.may_read()))', t);
  END LOOP;
  -- not 'verification': only the verifier says whether the chain held, never a session that could be asked to
  FOREACH t IN ARRAY ARRAY['annotation', 'discrepancy', 'hold', 'retention', 'erasure', 'access', 'export'] LOOP
    EXECUTE format('CREATE POLICY tenant_write ON ledger.%I FOR INSERT TO mr_app WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['intake', 'evidence', 'payload', 'head', 'checkpoint', 'verification'] LOOP
    EXECUTE format('CREATE POLICY verifier_read ON ledger.%I FOR SELECT TO mr_maintenance USING (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['evidence', 'checkpoint', 'verification', 'annotation', 'retention', 'erasure', 'access', 'export'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON ledger.%I FOR EACH ROW EXECUTE FUNCTION ledger.append_only()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['annotation', 'hold', 'retention', 'erasure', 'access', 'export'] LOOP
    EXECUTE format('CREATE TRIGGER a_person BEFORE INSERT ON ledger.%I FOR EACH ROW EXECUTE FUNCTION ledger.person_guard()', t);
  END LOOP;
END
$$;

CREATE POLICY tenant_update ON ledger.discrepancy FOR UPDATE TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_update ON ledger.hold FOR UPDATE TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_read ON ledger.intake FOR SELECT TO mr_app USING (tenant_id = app.current_tenant() AND (SELECT ledger.may_read()));
CREATE POLICY verifier_write ON ledger.checkpoint FOR INSERT TO mr_maintenance WITH CHECK (true);
CREATE POLICY verifier_write ON ledger.verification FOR INSERT TO mr_maintenance WITH CHECK (true);
CREATE POLICY verifier_read ON ledger.discrepancy FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY verifier_read ON ledger.retention FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY verifier_read ON ledger.erasure FOR SELECT TO mr_maintenance USING (true);

CREATE TRIGGER content_guard BEFORE UPDATE OR DELETE ON ledger.payload FOR EACH ROW EXECUTE FUNCTION ledger.payload_guard();
CREATE TRIGGER a_checkpoint BEFORE INSERT ON ledger.checkpoint FOR EACH ROW EXECUTE FUNCTION ledger.checkpoint_guard();
CREATE TRIGGER a_case BEFORE INSERT OR UPDATE ON ledger.discrepancy FOR EACH ROW EXECUTE FUNCTION ledger.discrepancy_guard();
CREATE TRIGGER a_release BEFORE UPDATE ON ledger.hold FOR EACH ROW EXECUTE FUNCTION ledger.person_guard();
CREATE TRIGGER no_delete BEFORE DELETE ON ledger.discrepancy FOR EACH ROW EXECUTE FUNCTION ledger.append_only();
CREATE TRIGGER no_delete BEFORE DELETE ON ledger.hold FOR EACH ROW EXECUTE FUNCTION ledger.append_only();
CREATE TRIGGER z_erase AFTER INSERT ON ledger.erasure FOR EACH ROW EXECUTE FUNCTION ledger.erase();

-- ---- grants: applications never write the chain --------------------------------------------------------------------------
GRANT SELECT, INSERT ON ledger.intake TO mr_ledger;
GRANT DELETE ON ledger.intake, ledger.payload TO mr_ledger;
GRANT SELECT ON ledger.producer, ledger.class TO mr_ledger, mr_app, mr_maintenance;
GRANT SELECT, INSERT ON ledger.evidence, ledger.payload TO mr_ledger;
GRANT SELECT, INSERT, UPDATE ON ledger.head TO mr_ledger;
GRANT SELECT ON ledger.erasure TO mr_ledger;

GRANT SELECT ON ledger.intake, ledger.evidence, ledger.payload, ledger.checkpoint, ledger.verification, ledger.annotation,
  ledger.discrepancy, ledger.hold, ledger.retention, ledger.erasure, ledger.access, ledger.export, ledger.installed TO mr_app;
GRANT INSERT ON ledger.annotation, ledger.discrepancy, ledger.hold, ledger.retention, ledger.erasure, ledger.access,
  ledger.export TO mr_app;
GRANT UPDATE (state, method, resolution) ON ledger.discrepancy TO mr_app;
GRANT UPDATE (release_reason) ON ledger.hold TO mr_app;

GRANT SELECT ON ledger.intake, ledger.evidence, ledger.payload, ledger.head, ledger.checkpoint, ledger.verification, ledger.discrepancy,
  ledger.retention, ledger.erasure TO mr_maintenance;
GRANT INSERT ON ledger.checkpoint, ledger.verification TO mr_maintenance;

ALTER FUNCTION ledger.capture() OWNER TO mr_ledger;
ALTER FUNCTION ledger.seal(uuid, integer) OWNER TO mr_ledger;
ALTER FUNCTION ledger.checkpoint_guard() OWNER TO mr_ledger;
ALTER FUNCTION ledger.erase() OWNER TO mr_ledger;
REVOKE ALL ON FUNCTION ledger.seal(uuid, integer), ledger.detect() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ledger.seal(uuid, integer) TO mr_maintenance;
GRANT EXECUTE ON FUNCTION ledger.detect() TO mr_app;
GRANT EXECUTE ON FUNCTION ledger.canonical(text[]), ledger.micros(timestamptz), ledger.digest(text) TO mr_ledger;

-- ---- the producers: in the same transaction as the change, so that there is no change without its record -----------------
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.requested');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.operation FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state OR OLD.contradicted IS DISTINCT FROM NEW.contradicted)
  EXECUTE FUNCTION ledger.capture('operation.state');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_attempt FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.dispatch');
CREATE TRIGGER zz_evidence_answer AFTER UPDATE ON app.operation_attempt FOR EACH ROW
  WHEN (OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL) EXECUTE FUNCTION ledger.capture('operation.answer');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_approval FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.approval');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_decision FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.rulecheck');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_verification FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.attestation');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_evidence FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.provider');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.operation_callback FOR EACH ROW EXECUTE FUNCTION ledger.capture('operation.callback');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.action FOR EACH ROW EXECUTE FUNCTION ledger.capture('reply.state');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.action FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION ledger.capture('reply.state');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.approval FOR EACH ROW EXECUTE FUNCTION ledger.capture('reply.approval');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.policy_decision FOR EACH ROW EXECUTE FUNCTION ledger.capture('reply.rulecheck');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.authz_decision FOR EACH ROW EXECUTE FUNCTION ledger.capture('authorization.decision');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.authz_request FOR EACH ROW EXECUTE FUNCTION ledger.capture('authorization.request');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.authz_request FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION ledger.capture('authorization.request');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.authz_vote FOR EACH ROW EXECUTE FUNCTION ledger.capture('authorization.vote');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.authz_grant FOR EACH ROW EXECUTE FUNCTION ledger.capture('authorization.grant');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.authz_grant FOR EACH ROW
  WHEN (OLD.consumed_at IS DISTINCT FROM NEW.consumed_at OR OLD.revoked_at IS DISTINCT FROM NEW.revoked_at)
  EXECUTE FUNCTION ledger.capture('authorization.grant');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.decision_record FOR EACH ROW EXECUTE FUNCTION ledger.capture('policy.decision');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION ledger.capture('workflow.run');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.workflow_run FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state OR OLD.version IS DISTINCT FROM NEW.version) EXECUTE FUNCTION ledger.capture('workflow.run');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.workflow_history FOR EACH ROW EXECUTE FUNCTION ledger.capture('workflow.history');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.workflow_approval FOR EACH ROW EXECUTE FUNCTION ledger.capture('workflow.approval');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.workflow_task FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION ledger.capture('workflow.task');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.workflow_signal FOR EACH ROW EXECUTE FUNCTION ledger.capture('workflow.signal');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.ai_task FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION ledger.capture('ai.task');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.ai_attempt FOR EACH ROW
  WHEN (OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL) EXECUTE FUNCTION ledger.capture('ai.invocation');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.agent_run FOR EACH ROW EXECUTE FUNCTION ledger.capture('agent.run');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.agent_run FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION ledger.capture('agent.run');
CREATE TRIGGER zz_evidence_state AFTER UPDATE ON app.agent_step FOR EACH ROW
  WHEN (OLD.finished_at IS NULL AND NEW.finished_at IS NOT NULL) EXECUTE FUNCTION ledger.capture('agent.tool');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.context_access FOR EACH ROW EXECUTE FUNCTION ledger.capture('access.customer');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.content_access FOR EACH ROW EXECUTE FUNCTION ledger.capture('access.content');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.security_event FOR EACH ROW EXECUTE FUNCTION ledger.capture('security.event');
CREATE TRIGGER zz_evidence AFTER INSERT ON identity.admin_change FOR EACH ROW EXECUTE FUNCTION ledger.capture('security.admin_change');

CREATE TRIGGER zz_evidence AFTER INSERT ON ledger.annotation FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.annotation');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON ledger.discrepancy FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.discrepancy');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON ledger.hold FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.hold');
CREATE TRIGGER zz_evidence AFTER INSERT ON ledger.retention FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.retention');
CREATE TRIGGER zz_evidence AFTER INSERT ON ledger.erasure FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.erasure');
CREATE TRIGGER zz_evidence AFTER INSERT ON ledger.access FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.access');
CREATE TRIGGER zz_evidence AFTER INSERT ON ledger.export FOR EACH ROW EXECUTE FUNCTION ledger.capture('ledger.export');

-- bind each producer to the table whose trigger names it
UPDATE ledger.producer p SET source = t.tgrelid::regclass FROM pg_catalog.pg_trigger t
  WHERE t.tgfoid = 'ledger.capture()'::regprocedure
    AND t.tgargs = convert_to(p.code, 'UTF8') || '\x00'::bytea;

-- only now that the triggers exist: without EXECUTE nobody can attach these privileged functions to a table of their own.
-- Existing triggers keep firing, because EXECUTE is checked when a trigger is created.
REVOKE ALL ON FUNCTION ledger.capture(), ledger.erase(), ledger.checkpoint_guard() FROM PUBLIC;

COMMIT;
