-- migration: 001_commercial
-- domain: commercial
-- purpose: Phase 28. Plans, commercial accounts, subscriptions, entitlements and their enforcement, usage, invoices, credits,
--   payments and billing exceptions. A workspace with no subscription is not restricted in any way. Inbound customer messages
--   are counted and never refused.
-- compatibility: expand
-- recovery: forward-only: disable the zz_commercial_* triggers to stop enforcement and metering
-- tenant-impact: high
-- security-review: not yet reviewed. SECURITY DEFINER functions owned by the superuser read and write across row security;
--   each is keyed by the tenant of the row that fired it or by app.current_tenant().
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires every earlier migration. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('commercial.read',   'See the subscription, entitlements, usage and invoices', false),
  ('commercial.manage', 'Subscribe, change plan, cancel and pay', true);
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'commercial.%';

CREATE SCHEMA commercial AUTHORIZATION mr_owner;
REVOKE ALL ON SCHEMA commercial FROM PUBLIC;
GRANT USAGE ON SCHEMA commercial TO mr_app, mr_ingress, mr_maintenance, mr_platform;

SET ROLE mr_owner;

-- ---- catalogue -------------------------------------------------------------------------------------------------------------
-- kind: 'count' is how many exist now; 'period' is how many in a billing period. Only enforceable keys may be hard limits.
CREATE TABLE commercial.entitlement_kind (
  key         text    PRIMARY KEY,
  kind        text    NOT NULL CHECK (kind IN ('count', 'period')),
  enforceable boolean NOT NULL,
  unit        text    NOT NULL,
  counted     text    NOT NULL -- when one is counted
);
INSERT INTO commercial.entitlement_kind VALUES
  ('seats',             'count',  true,  'member',     'a membership is invited or active'),
  ('connectors',        'count',  true,  'connector',  'an installation exists and is not decommissioned'),
  ('ai_tasks',          'period', true,  'task',       'a model task succeeds; reserved when it is queued, returned if it fails'),
  ('messages_received', 'period', false, 'message',    'an inbound message is stored'),
  ('messages_sent',     'period', false, 'message',    'a reply is confirmed as succeeded'),
  ('workflow_runs',     'period', false, 'run',        'a workflow run succeeds');

CREATE TABLE commercial.plan (
  key          text        NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  version      integer     NOT NULL CHECK (version >= 1),
  name         text        NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  currency     text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  billing      text        NOT NULL CHECK (billing IN ('month', 'year')),
  amount_minor bigint      NOT NULL CHECK (amount_minor >= 0), -- the currency's smallest unit; tax is not included
  trial_days   integer     NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90),
  state        text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published', 'retired')),
  created_by   uuid        NOT NULL,
  approved_by  uuid,
  published_at timestamptz,
  PRIMARY KEY (key, version)
);
CREATE TABLE commercial.plan_limit (
  plan_key      text    NOT NULL,
  plan_version  integer NOT NULL,
  entitlement   text    NOT NULL REFERENCES commercial.entitlement_kind (key),
  limit_value   bigint  CHECK (limit_value >= 0), -- NULL: included without limit
  mode          text    NOT NULL CHECK (mode IN ('hard', 'soft')),
  overage_unit  bigint  NOT NULL DEFAULT 1 CHECK (overage_unit >= 1),
  overage_minor bigint  NOT NULL DEFAULT 0 CHECK (overage_minor >= 0), -- price per started unit above the limit, soft only
  PRIMARY KEY (plan_key, plan_version, entitlement),
  FOREIGN KEY (plan_key, plan_version) REFERENCES commercial.plan (key, version)
);

-- ---- accounts and subscriptions --------------------------------------------------------------------------------------------
CREATE TABLE commercial.account (
  id            uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  legal_name    text        NOT NULL CHECK (length(btrim(legal_name)) BETWEEN 2 AND 200),
  billing_email text        NOT NULL CHECK (billing_email ~ '^[^@\s]+@[^@\s]+$' AND length(billing_email) <= 200),
  country       text        NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  auto_finalize boolean     NOT NULL DEFAULT false, -- set by an operator who has settled the tax treatment
  created_by    uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  changed_by    uuid
);
CREATE TABLE commercial.account_tenant ( -- one account may pay for several workspaces; a workspace has one payer
  tenant_id  uuid NOT NULL PRIMARY KEY REFERENCES platform.tenant (id),
  account_id uuid NOT NULL REFERENCES commercial.account (id),
  created_by uuid NOT NULL
);
CREATE TABLE commercial.subscription (
  id                   uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id            uuid        NOT NULL REFERENCES platform.tenant (id),
  account_id           uuid        NOT NULL REFERENCES commercial.account (id),
  plan_key             text        NOT NULL,
  plan_version         integer     NOT NULL,
  state                text        NOT NULL CHECK (state IN ('pending_payment', 'trialing', 'active', 'past_due', 'suspended', 'cancelled', 'expired')),
  anchor               timestamptz NOT NULL,
  period_start         timestamptz NOT NULL,
  period_end           timestamptz NOT NULL CHECK (period_end > period_start),
  trial_used           boolean     NOT NULL DEFAULT false,
  cancel_at_period_end boolean     NOT NULL DEFAULT false,
  next_plan_key        text,
  next_plan_version    integer,
  state_since          timestamptz NOT NULL DEFAULT now(),
  reason               text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  changed_by           uuid,       -- the operator, when a person made the change
  UNIQUE (tenant_id, id),
  FOREIGN KEY (plan_key, plan_version) REFERENCES commercial.plan (key, version),
  FOREIGN KEY (next_plan_key, next_plan_version) REFERENCES commercial.plan (key, version)
);
CREATE UNIQUE INDEX subscription_live ON commercial.subscription (tenant_id) WHERE state NOT IN ('cancelled', 'expired');

-- The plan a period started on. A change part way through moves what may be used at once, but the period is billed for usage,
-- seats and tiers at the prices it opened with; the difference in the fee is the proration invoice.
ALTER TABLE commercial.subscription ADD COLUMN period_plan_key text, ADD COLUMN period_plan_version integer;
CREATE FUNCTION commercial.period_plan() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.period_start <> OLD.period_start OR OLD.state IN ('trialing', 'pending_payment') THEN
    NEW.period_plan_key := NEW.plan_key;
    NEW.period_plan_version := NEW.plan_version;
  ELSE
    NEW.period_plan_key := OLD.period_plan_key;
    NEW.period_plan_version := OLD.period_plan_version;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER zz_period_plan BEFORE INSERT OR UPDATE ON commercial.subscription
  FOR EACH ROW EXECUTE FUNCTION commercial.period_plan();
CREATE UNIQUE INDEX one_trial_per_account ON commercial.subscription (account_id) WHERE trial_used;
CREATE TABLE commercial.subscription_event (
  seq             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id       uuid        NOT NULL,
  subscription_id uuid        NOT NULL,
  from_state      text,
  to_state        text        NOT NULL,
  plan_key        text        NOT NULL,
  plan_version    integer     NOT NULL,
  reason          text        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE commercial.entitlement_grant ( -- a time-limited override: requested by one operator, approved by another
  id           uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  entitlement  text        NOT NULL REFERENCES commercial.entitlement_kind (key),
  limit_value  bigint      CHECK (limit_value >= 0),
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz NOT NULL CHECK (ends_at > starts_at),
  reason       text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 300),
  requested_by uuid        NOT NULL,
  approved_by  uuid,
  revoked_at   timestamptz,
  revoked_by   uuid
);

CREATE TABLE commercial.request ( -- what a workspace asks for; the worker carries it out
  id           uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  kind         text        NOT NULL CHECK (kind IN ('subscribe', 'change_plan', 'cancel', 'resume', 'pay')),
  plan_key     text,
  plan_version integer,
  invoice_id   uuid,
  provider     text        CHECK (provider IN ('paystack', 'stripe')),
  state        text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'refused')),
  result       text        CHECK (length(result) <= 200),
  requested_by uuid        NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX request_open ON commercial.request (tenant_id, kind) WHERE state = 'open';

-- ---- money -----------------------------------------------------------------------------------------------------------------
CREATE TABLE commercial.invoice_counter (only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row), last bigint NOT NULL);
INSERT INTO commercial.invoice_counter VALUES (true, 0);
CREATE TABLE commercial.invoice (
  id              uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  account_id      uuid        NOT NULL REFERENCES commercial.account (id),
  subscription_id uuid        NOT NULL,
  reason          text        NOT NULL CHECK (reason IN ('first', 'renewal', 'upgrade', 'final')),
  number          text        UNIQUE, -- given at finalisation, without gaps
  period_start    timestamptz NOT NULL,
  period_end      timestamptz NOT NULL,
  currency        text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  state           text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'open', 'paid', 'void')),
  total_minor     bigint      NOT NULL CHECK (total_minor >= 0),
  due_on          date,
  finalized_by    uuid,
  finalized_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (subscription_id, reason, period_start),
  FOREIGN KEY (tenant_id, subscription_id) REFERENCES commercial.subscription (tenant_id, id)
);
CREATE TABLE commercial.invoice_line (
  tenant_id    uuid    NOT NULL,
  invoice_id   uuid    NOT NULL,
  line         integer NOT NULL CHECK (line >= 1),
  kind         text    NOT NULL CHECK (kind IN ('plan', 'overage', 'proration', 'units', 'tax')),
  description  text    NOT NULL CHECK (length(description) <= 200),
  quantity     bigint  NOT NULL CHECK (quantity >= 0),
  unit_minor   bigint  NOT NULL CHECK (unit_minor >= 0),
  amount_minor bigint  NOT NULL CHECK (amount_minor >= 0),
  provenance   jsonb   NOT NULL, -- plan version, period, used, included: enough to calculate it again
  PRIMARY KEY (invoice_id, line),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES commercial.invoice (tenant_id, id)
);
CREATE TABLE commercial.credit_note (
  id           uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id    uuid        NOT NULL,
  invoice_id   uuid        NOT NULL,
  amount_minor bigint      NOT NULL CHECK (amount_minor > 0),
  reason       text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 300),
  requested_by uuid        NOT NULL,
  approved_by  uuid,
  approved_at  timestamptz,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES commercial.invoice (tenant_id, id)
);
CREATE TABLE commercial.payment (
  id           uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY, -- also the reference and idempotency key sent to the provider
  tenant_id    uuid        NOT NULL,
  invoice_id   uuid        NOT NULL,
  provider     text        NOT NULL CHECK (provider IN ('paystack', 'stripe', 'manual')),
  provider_ref text        CHECK (length(provider_ref) <= 200),
  amount_minor bigint      NOT NULL CHECK (amount_minor > 0),
  currency     text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  state        text        NOT NULL CHECK (state IN ('initiated', 'pending', 'unknown', 'confirmed', 'failed', 'refunded')),
  checkout_url text        CHECK (checkout_url ~ '^https://' AND length(checkout_url) <= 2000),
  note         text        CHECK (length(note) <= 300),
  operator     uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  checked_at   timestamptz,
  confirmed_at timestamptz,
  refunded_at  timestamptz,
  UNIQUE (provider, provider_ref),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES commercial.invoice (tenant_id, id)
);
CREATE UNIQUE INDEX payment_in_flight ON commercial.payment (invoice_id) WHERE state IN ('initiated', 'pending', 'unknown');
CREATE TABLE commercial.provider_event ( -- as received; believed only after the worker verifies it and asks the provider
  provider    text        NOT NULL CHECK (provider IN ('paystack', 'stripe')),
  event_id    text        NOT NULL CHECK (length(event_id) BETWEEN 1 AND 200),
  payment_id  uuid        NOT NULL REFERENCES commercial.payment (id),
  body        bytea       NOT NULL CHECK (octet_length(body) <= 65536),
  signature   text        NOT NULL CHECK (length(signature) <= 1000),
  received_at timestamptz NOT NULL DEFAULT now(),
  applied_at  timestamptz,
  result      text        CHECK (length(result) <= 60),
  PRIMARY KEY (provider, event_id)
);
CREATE TABLE commercial.billing_exception (
  id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id   uuid        NOT NULL,
  kind        text        NOT NULL CHECK (kind ~ '^[a-z_]{3,40}$'),
  subject     text        NOT NULL CHECK (length(subject) <= 100),
  detail      text        NOT NULL CHECK (length(detail) <= 300),
  state       text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  resolution  text        CHECK (length(btrim(resolution)) BETWEEN 20 AND 500),
  closed_by   uuid,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz
);
CREATE UNIQUE INDEX exception_open ON commercial.billing_exception (kind, subject) WHERE state = 'open';

-- ---- usage -----------------------------------------------------------------------------------------------------------------
CREATE TABLE app.usage_event ( -- what happened; never edited. A correction is another row pointing at the first.
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  meter       text        NOT NULL,
  meter_version integer   NOT NULL DEFAULT 1,
  quantity    bigint      NOT NULL CHECK (quantity <> 0),
  source      text        NOT NULL CHECK (length(source) <= 120), -- the row that proves it; one event per source
  occurred_at timestamptz NOT NULL DEFAULT now(),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  corrects    uuid,
  reason      text        CHECK (length(btrim(reason)) BETWEEN 10 AND 300),
  actor       uuid,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, meter, source)
);
CREATE INDEX usage_by_period ON app.usage_event (tenant_id, meter, occurred_at);
CREATE TABLE app.usage_counter (
  tenant_id    uuid        NOT NULL,
  entitlement  text        NOT NULL,
  period_start timestamptz NOT NULL,
  used         bigint      NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, entitlement, period_start)
);
CREATE TABLE app.usage_reservation (
  tenant_id    uuid        NOT NULL,
  entitlement  text        NOT NULL,
  source       text        NOT NULL CHECK (length(source) <= 120),
  period_start timestamptz NOT NULL,
  state        text        NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'consumed', 'released', 'refused')),
  PRIMARY KEY (tenant_id, entitlement, source)
);

-- ---- row security ----------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['commercial.account_tenant', 'commercial.subscription', 'commercial.subscription_event',
      'commercial.entitlement_grant', 'commercial.request', 'commercial.invoice', 'commercial.invoice_line',
      'commercial.credit_note', 'commercial.payment', 'commercial.billing_exception', 'app.usage_event',
      'app.usage_counter', 'app.usage_reservation'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY platform_side ON %s TO mr_platform, mr_maintenance USING (true) WITH CHECK (true)', t);
  END LOOP;
  -- a workspace reads its own, with the permission
  FOREACH t IN ARRAY ARRAY['commercial.subscription', 'commercial.request', 'commercial.invoice', 'commercial.invoice_line',
      'commercial.credit_note', 'commercial.payment', 'app.usage_event'] LOOP
    EXECUTE format('CREATE POLICY tenant_read ON %s FOR SELECT TO mr_app USING (tenant_id = app.current_tenant()
      AND app.current_principal() IS NOT NULL AND app.authz_holds(app.current_principal(), ''commercial.read''))', t);
    EXECUTE format('GRANT SELECT ON %s TO mr_app', t);
  END LOOP;
END
$$;
CREATE POLICY tenant_ask ON commercial.request FOR INSERT TO mr_app WITH CHECK (tenant_id = app.current_tenant()
  AND requested_by = app.current_principal() AND app.authz_holds(app.current_principal(), 'commercial.manage'));
GRANT INSERT (tenant_id, kind, plan_key, plan_version, invoice_id, provider, requested_by) ON commercial.request TO mr_app;
-- published plans are the price list
GRANT SELECT ON commercial.plan, commercial.plan_limit, commercial.entitlement_kind TO mr_app;

GRANT SELECT ON ALL TABLES IN SCHEMA commercial TO mr_platform, mr_maintenance;
GRANT SELECT ON app.usage_event, app.usage_counter, app.usage_reservation TO mr_platform, mr_maintenance;
GRANT INSERT ON commercial.plan, commercial.plan_limit, commercial.account, commercial.account_tenant,
  commercial.entitlement_grant, commercial.credit_note, commercial.payment TO mr_platform;
GRANT UPDATE (state, approved_by) ON commercial.plan TO mr_platform;
GRANT UPDATE (auto_finalize, billing_email, changed_by) ON commercial.account TO mr_platform;
GRANT UPDATE (state, reason, cancel_at_period_end, changed_by) ON commercial.subscription TO mr_platform;
GRANT UPDATE (approved_by, revoked_at, revoked_by) ON commercial.entitlement_grant TO mr_platform;
GRANT UPDATE (approved_by) ON commercial.credit_note TO mr_platform;
GRANT UPDATE (state, finalized_by) ON commercial.invoice TO mr_platform;
GRANT UPDATE (state, note, operator) ON commercial.payment TO mr_platform;
GRANT UPDATE (state, resolution, closed_by) ON commercial.billing_exception TO mr_platform;

GRANT INSERT, UPDATE ON commercial.subscription, commercial.invoice, commercial.invoice_line, commercial.payment,
  commercial.billing_exception TO mr_maintenance;
GRANT UPDATE (state, result) ON commercial.request TO mr_maintenance;
GRANT UPDATE (applied_at, result) ON commercial.provider_event TO mr_maintenance;

RESET ROLE;

-- ---- guards: what may change, and by whom ----------------------------------------------------------------------------------
-- An operator's change is authenticated; the billing worker's is not a person's.
CREATE FUNCTION commercial.actor(p_operator uuid) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF session_user <> 'mr_maintenance' THEN
    PERFORM events.authenticate_operator(p_operator);
  END IF;
END
$$;

CREATE FUNCTION commercial.plan_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'plan: never removed; retire it' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.created_by);
    NEW.state := 'draft'; NEW.approved_by := NULL; NEW.published_at := NULL;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['state', 'approved_by', 'published_at']) <> (to_jsonb(OLD) - ARRAY['state', 'approved_by', 'published_at']) THEN
    RAISE EXCEPTION 'plan: a version is never changed; draft another' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'published' THEN
    PERFORM events.authenticate_operator(NEW.approved_by);
    IF NEW.approved_by = OLD.created_by THEN
      RAISE EXCEPTION 'plan: published by someone other than its author' USING ERRCODE = '42501';
    END IF;
    NEW.published_at := now();
  ELSIF NOT (OLD.state = 'published' AND NEW.state = 'retired') THEN
    RAISE EXCEPTION 'plan: transition not allowed' USING ERRCODE = '55000';
  ELSE
    NEW.approved_by := OLD.approved_by;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.plan FOR EACH ROW EXECUTE FUNCTION commercial.plan_guard();

CREATE FUNCTION commercial.limit_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR NOT EXISTS (SELECT 1 FROM commercial.plan p
       WHERE p.key = NEW.plan_key AND p.version = NEW.plan_version AND p.state = 'draft') THEN
    RAISE EXCEPTION 'plan: limits are written while it is a draft and never changed' USING ERRCODE = '55000';
  END IF;
  IF NEW.mode = 'hard' AND (NOT (SELECT k.enforceable FROM commercial.entitlement_kind k WHERE k.key = NEW.entitlement)
                            OR NEW.overage_minor > 0) THEN
    RAISE EXCEPTION 'plan: this entitlement cannot be a hard limit, or a hard limit has no overage price' USING ERRCODE = '22023';
  END IF;
  IF NEW.overage_minor > 0 AND (SELECT k.kind FROM commercial.entitlement_kind k WHERE k.key = NEW.entitlement) = 'count' THEN
    RAISE EXCEPTION 'plan: seats and connectors are charged by tiers, not overage' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.plan_limit FOR EACH ROW EXECUTE FUNCTION commercial.limit_guard();

CREATE FUNCTION commercial.account_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'account: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.created_by);
  ELSE
    PERFORM events.authenticate_operator(NEW.changed_by);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.account FOR EACH ROW EXECUTE FUNCTION commercial.account_guard();
CREATE TRIGGER guard BEFORE INSERT OR DELETE ON commercial.account_tenant FOR EACH ROW EXECUTE FUNCTION commercial.account_guard();

CREATE FUNCTION commercial.subscription_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- a direct change by an operator is authenticated; settlement reached through another trigger is not a person's
  IF TG_OP = 'UPDATE' AND session_user = 'mr_platform' AND pg_trigger_depth() = 1 THEN
    PERFORM events.authenticate_operator(NEW.changed_by);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'subscription: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM commercial.plan p WHERE p.key = NEW.plan_key AND p.version = NEW.plan_version AND p.state = 'published')
       OR NOT EXISTS (SELECT 1 FROM commercial.account_tenant a WHERE a.tenant_id = NEW.tenant_id AND a.account_id = NEW.account_id)
       OR NEW.state NOT IN ('pending_payment', 'trialing', 'active') THEN
      RAISE EXCEPTION 'subscription: needs a published plan and the workspace''s own account' USING ERRCODE = '22023';
    END IF;
    -- starting active without a payment is an operator's decision, not the worker's
    IF NEW.state = 'active' AND session_user = 'mr_maintenance' THEN
      RAISE EXCEPTION 'subscription: becomes active when paid' USING ERRCODE = '42501';
    END IF;
    NEW.state_since := now();
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.account_id <> OLD.account_id THEN
    RAISE EXCEPTION 'subscription: owner never changes' USING ERRCODE = '55000';
  END IF;
  IF NEW.state <> OLD.state THEN
    IF (OLD.state, NEW.state) NOT IN (('pending_payment', 'active'), ('pending_payment', 'suspended'), ('pending_payment', 'cancelled'), ('pending_payment', 'expired'),
        ('trialing', 'active'), ('trialing', 'past_due'), ('trialing', 'cancelled'), ('trialing', 'expired'),
        ('active', 'past_due'), ('active', 'cancelled'), ('past_due', 'active'), ('past_due', 'suspended'), ('past_due', 'cancelled'),
        ('suspended', 'active'), ('suspended', 'cancelled'), ('suspended', 'expired')) THEN
      RAISE EXCEPTION 'subscription: transition not allowed' USING ERRCODE = '55000';
    END IF;
    NEW.state_since := now();
  ELSIF OLD.state IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION 'subscription: ended; start another' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.subscription FOR EACH ROW EXECUTE FUNCTION commercial.subscription_guard();

CREATE FUNCTION commercial.subscription_history() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' OR OLD.state <> NEW.state OR OLD.plan_key <> NEW.plan_key OR OLD.plan_version <> NEW.plan_version THEN
    INSERT INTO commercial.subscription_event (tenant_id, subscription_id, from_state, to_state, plan_key, plan_version, reason)
    VALUES (NEW.tenant_id, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.state END, NEW.state, NEW.plan_key, NEW.plan_version, NEW.reason);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER history AFTER INSERT OR UPDATE ON commercial.subscription FOR EACH ROW EXECUTE FUNCTION commercial.subscription_history();

-- grants and credit notes: one operator asks, another approves, nothing else changes
CREATE FUNCTION commercial.two_person_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'commercial: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.requested_by);
    NEW.approved_by := NULL;
    IF TG_TABLE_NAME = 'credit_note' AND NOT EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.id = NEW.invoice_id
         AND i.tenant_id = NEW.tenant_id AND i.state IN ('open', 'paid')) THEN
      RAISE EXCEPTION 'credit note: only against a finalised invoice' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'entitlement_grant' THEN
    IF OLD.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'grant: already revoked' USING ERRCODE = '55000';
    END IF;
    IF NEW.revoked_at IS NOT NULL THEN
      PERFORM events.authenticate_operator(NEW.revoked_by);
      NEW.approved_by := OLD.approved_by; -- revoking approves nothing
      NEW.revoked_at := now();
      RETURN NEW;
    END IF;
    NEW.revoked_by := NULL;
  END IF;
  IF OLD.approved_by IS NOT NULL THEN
    RAISE EXCEPTION 'commercial: already approved' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.approved_by);
  IF NEW.approved_by = OLD.requested_by THEN
    RAISE EXCEPTION 'commercial: approved by someone other than who asked' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'credit_note' THEN
    PERFORM 1 FROM commercial.invoice i WHERE i.id = OLD.invoice_id FOR UPDATE; -- credits against one invoice take turns
    IF OLD.amount_minor + coalesce((SELECT sum(c.amount_minor) FROM commercial.credit_note c
          WHERE c.invoice_id = OLD.invoice_id AND c.approved_by IS NOT NULL), 0)
       > (SELECT i.total_minor FROM commercial.invoice i WHERE i.id = OLD.invoice_id) THEN
      RAISE EXCEPTION 'credit note: more than the invoice' USING ERRCODE = '22023';
    END IF;
    NEW.approved_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.entitlement_grant FOR EACH ROW EXECUTE FUNCTION commercial.two_person_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.credit_note FOR EACH ROW EXECUTE FUNCTION commercial.two_person_guard();

CREATE FUNCTION commercial.next_invoice_number() RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE commercial.invoice_counter SET last = last + 1 RETURNING 'MR-' || lpad(last::text, 8, '0')
$$;
-- only the roles that finalise invoices; anyone else calling it would leave gaps in the numbers
REVOKE ALL ON FUNCTION commercial.next_invoice_number() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commercial.next_invoice_number() TO mr_platform, mr_maintenance;

CREATE FUNCTION commercial.invoice_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoice: never removed; void it' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'draft'; NEW.number := NULL; NEW.finalized_by := NULL; NEW.finalized_at := NULL;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['state', 'number', 'finalized_by', 'finalized_at', 'due_on'])
     <> (to_jsonb(OLD) - ARRAY['state', 'number', 'finalized_by', 'finalized_at', 'due_on']) THEN
    RAISE EXCEPTION 'invoice: amounts and terms are never changed; credit or void' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'open' THEN
    IF session_user = 'mr_maintenance' THEN
      IF NOT (SELECT a.auto_finalize FROM commercial.account a WHERE a.id = OLD.account_id) THEN
        RAISE EXCEPTION 'invoice: this account is reviewed by a person' USING ERRCODE = '42501';
      END IF;
    ELSE
      PERFORM events.authenticate_operator(NEW.finalized_by);
    END IF;
    IF OLD.total_minor <> coalesce((SELECT sum(l.amount_minor) FROM commercial.invoice_line l WHERE l.invoice_id = OLD.id), 0) THEN
      RAISE EXCEPTION 'invoice: total does not match its lines' USING ERRCODE = '55000';
    END IF;
    NEW.number := commercial.next_invoice_number();
    NEW.finalized_at := now();
    NEW.due_on := current_date + 14;
    IF OLD.total_minor = 0 THEN NEW.state := 'paid'; END IF;
  ELSIF OLD.state IN ('draft', 'open') AND NEW.state = 'void' AND NEW.finalized_by IS NOT DISTINCT FROM OLD.finalized_by
        AND EXISTS (SELECT 1 FROM commercial.subscription s WHERE s.id = OLD.subscription_id AND s.state = 'cancelled'
                    AND s.reason = 'withdrawn before payment') THEN
    NULL; -- the workspace withdrew before paying: nothing was ever owed, and no person needs to say so
  ELSIF (OLD.state = 'draft' AND NEW.state = 'void') THEN
    PERFORM commercial.actor(NEW.finalized_by);
  ELSIF OLD.state = 'open' AND NEW.state = 'void' THEN
    PERFORM events.authenticate_operator(NEW.finalized_by);
    NEW.number := OLD.number; NEW.due_on := OLD.due_on; NEW.finalized_at := OLD.finalized_at;
  ELSIF OLD.state = 'open' AND NEW.state = 'paid' AND pg_trigger_depth() > 1 THEN
    NULL; -- only settlement, reached from a payment or a credit
  ELSE
    RAISE EXCEPTION 'invoice: transition not allowed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.invoice FOR EACH ROW EXECUTE FUNCTION commercial.invoice_guard();

CREATE FUNCTION commercial.line_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR NOT EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.id = NEW.invoice_id AND i.state = 'draft') THEN
    RAISE EXCEPTION 'invoice: lines are written on a draft and never changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.invoice_line FOR EACH ROW EXECUTE FUNCTION commercial.line_guard();

CREATE FUNCTION commercial.payment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM commercial.invoice i WHERE i.id = NEW.invoice_id AND i.tenant_id = NEW.tenant_id
                   AND i.state = 'open' AND i.currency = NEW.currency) THEN
      RAISE EXCEPTION 'payment: only for an open invoice, in its currency' USING ERRCODE = '22023';
    END IF;
    -- money that arrived outside a provider is recorded by a named operator with its evidence
    IF NEW.provider = 'manual' THEN
      PERFORM events.authenticate_operator(NEW.operator);
      IF coalesce(length(btrim(NEW.note)), 0) < 10 THEN
        RAISE EXCEPTION 'payment: say what shows the money arrived' USING ERRCODE = '22023';
      END IF;
      NEW.state := 'initiated';
    ELSIF session_user <> 'mr_maintenance' OR NEW.state <> 'initiated' THEN
      RAISE EXCEPTION 'payment: provider payments are started by the worker' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.invoice_id <> OLD.invoice_id OR NEW.tenant_id <> OLD.tenant_id OR NEW.amount_minor <> OLD.amount_minor
     OR NEW.currency <> OLD.currency OR NEW.provider <> OLD.provider
     OR (OLD.provider_ref IS NOT NULL AND NEW.provider_ref IS DISTINCT FROM OLD.provider_ref) THEN
    RAISE EXCEPTION 'payment: what was paid never changes' USING ERRCODE = '55000';
  END IF;
  IF NEW.state <> OLD.state THEN
    IF (OLD.state, NEW.state) NOT IN (('initiated', 'pending'), ('initiated', 'unknown'), ('initiated', 'failed'), ('initiated', 'confirmed'),
        ('pending', 'confirmed'), ('pending', 'failed'), ('pending', 'unknown'), ('unknown', 'pending'), ('unknown', 'confirmed'),
        ('unknown', 'failed'), ('failed', 'confirmed'), ('confirmed', 'refunded')) THEN
      RAISE EXCEPTION 'payment: transition not allowed' USING ERRCODE = '55000';
    END IF;
    -- a provider payment is confirmed only by the worker that asked the provider
    IF NEW.state = 'confirmed' AND NEW.provider <> 'manual' AND session_user <> 'mr_maintenance' THEN
      RAISE EXCEPTION 'payment: confirmed by asking the provider' USING ERRCODE = '42501';
    END IF;
    IF NEW.state = 'refunded' OR NEW.provider = 'manual' THEN
      PERFORM commercial.actor(NEW.operator);
    END IF;
    IF NEW.state = 'confirmed' THEN NEW.confirmed_at := now(); END IF;
    IF NEW.state = 'refunded' THEN NEW.refunded_at := now(); END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.payment FOR EACH ROW EXECUTE FUNCTION commercial.payment_guard();

-- A paid invoice, including one for nothing, makes a subscription waiting on it active, if nothing else is overdue.
CREATE FUNCTION commercial.invoice_paid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE commercial.subscription s SET state = 'active', reason = 'invoice ' || NEW.number || ' paid'
   WHERE s.id = NEW.subscription_id AND s.state IN ('pending_payment', 'past_due', 'suspended')
     AND NOT EXISTS (SELECT 1 FROM commercial.invoice o WHERE o.subscription_id = s.id AND o.state = 'open' AND o.due_on < current_date);
  RETURN NULL;
END
$$;
CREATE TRIGGER paid AFTER UPDATE ON commercial.invoice FOR EACH ROW WHEN (NEW.state = 'paid' AND OLD.state <> 'paid')
  EXECUTE FUNCTION commercial.invoice_paid();

-- An invoice covered by confirmed payments and approved credits is paid.
CREATE FUNCTION commercial.settle() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  inv commercial.invoice;
BEGIN
  SELECT * INTO inv FROM commercial.invoice i WHERE i.id = NEW.invoice_id FOR UPDATE;
  IF inv.state = 'open' AND inv.total_minor <=
       coalesce((SELECT sum(p.amount_minor) FROM commercial.payment p WHERE p.invoice_id = inv.id AND p.state = 'confirmed'), 0)
     + coalesce((SELECT sum(c.amount_minor) FROM commercial.credit_note c WHERE c.invoice_id = inv.id AND c.approved_by IS NOT NULL), 0)
  THEN
    UPDATE commercial.invoice SET state = 'paid' WHERE id = inv.id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER settle AFTER INSERT OR UPDATE ON commercial.payment FOR EACH ROW EXECUTE FUNCTION commercial.settle();
CREATE TRIGGER settle AFTER UPDATE ON commercial.credit_note FOR EACH ROW EXECUTE FUNCTION commercial.settle();

CREATE FUNCTION commercial.exception_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.state = 'closed' OR NEW.kind <> OLD.kind OR NEW.subject <> OLD.subject OR NEW.detail <> OLD.detail THEN
    RAISE EXCEPTION 'billing exception: closed once, never rewritten' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.closed_by);
  IF NEW.resolution IS NULL THEN
    RAISE EXCEPTION 'billing exception: say what was found' USING ERRCODE = '22023';
  END IF;
  NEW.closed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON commercial.billing_exception FOR EACH ROW EXECUTE FUNCTION commercial.exception_guard();

CREATE FUNCTION app.usage_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'usage: never edited or removed; record a correction' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.usage_event FOR EACH ROW EXECUTE FUNCTION app.usage_append_only();

-- ---- entitlement: one place decides ----------------------------------------------------------------------------------------
-- Order: a suspended or ended subscription stops new enforceable use; then an approved grant in its window; then the plan.
-- A workspace that never subscribed, or is waiting to pay for its first subscription, is not limited. One that had a
-- subscription end does not get unlimited use back by subscribing again and not paying.
CREATE FUNCTION commercial.effective(p_tenant uuid, p_key text, OUT limit_value bigint, OUT mode text, OUT source text, OUT reason text,
  OUT period_start timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  s commercial.subscription;
  g commercial.entitlement_grant;
  l commercial.plan_limit;
BEGIN
  mode := 'none'; source := 'none'; reason := 'not_governed';
  period_start := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  SELECT * INTO s FROM commercial.subscription x WHERE x.tenant_id = p_tenant AND x.state NOT IN ('cancelled', 'expired');
  IF NOT FOUND OR s.state = 'pending_payment' THEN
    -- a subscription withdrawn before it was ever paid for never governed anything
    IF EXISTS (SELECT 1 FROM commercial.subscription x WHERE x.tenant_id = p_tenant AND x.state IN ('cancelled', 'expired')
               AND x.reason <> 'withdrawn before payment')
       AND (SELECT k.enforceable FROM commercial.entitlement_kind k WHERE k.key = p_key) THEN
      limit_value := 0; mode := 'hard'; source := 'subscription'; reason := 'subscription_ended';
    END IF;
    RETURN;
  END IF;
  -- use after the period's end belongs to the next one, whether or not the worker has rolled it yet
  period_start := CASE WHEN now() >= s.period_end THEN s.period_end ELSE s.period_start END;
  IF s.state = 'suspended' AND (SELECT k.enforceable FROM commercial.entitlement_kind k WHERE k.key = p_key) THEN
    limit_value := 0; mode := 'hard'; source := 'subscription'; reason := 'subscription_suspended';
    RETURN;
  END IF;
  SELECT * INTO l FROM commercial.plan_limit x WHERE x.plan_key = s.plan_key AND x.plan_version = s.plan_version AND x.entitlement = p_key;
  IF FOUND THEN
    limit_value := l.limit_value; mode := l.mode; source := 'plan:' || s.plan_key || ':' || s.plan_version; reason := 'plan';
  ELSE
    source := 'plan:' || s.plan_key || ':' || s.plan_version; reason := 'not_limited';
  END IF;
  SELECT * INTO g FROM commercial.entitlement_grant x WHERE x.tenant_id = p_tenant AND x.entitlement = p_key
    AND x.approved_by IS NOT NULL AND x.revoked_at IS NULL AND x.starts_at <= now() AND x.ends_at > now()
    ORDER BY x.limit_value DESC NULLS FIRST, x.id LIMIT 1;
  IF FOUND THEN
    limit_value := g.limit_value; mode := CASE WHEN mode = 'soft' THEN 'soft' ELSE 'hard' END; source := 'grant:' || g.id; reason := 'grant';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION commercial.effective(uuid, text) FROM PUBLIC;

-- What the workspace is entitled to and has used, for the person asking.
CREATE FUNCTION app.entitlements() RETURNS TABLE (entitlement text, unit text, counted text, limit_value bigint, used bigint, mode text,
  source text, reason text, period_start timestamptz, evaluated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE t uuid := app.current_tenant();
BEGIN
  PERFORM app.require('commercial.read');
  RETURN QUERY
    SELECT k.key, k.unit, k.counted, e.limit_value,
      CASE k.key
        WHEN 'seats' THEN (SELECT count(*) FROM app.membership m WHERE m.tenant_id = t AND m.status IN ('invited', 'active')
                         AND NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id AND p.kind = 'service'))
        WHEN 'connectors' THEN (SELECT count(*) FROM app.integration_installation i WHERE i.tenant_id = t AND i.state <> 'decommissioned')
        ELSE coalesce((SELECT c.used FROM app.usage_counter c WHERE c.tenant_id = t AND c.entitlement = k.key AND c.period_start = e.period_start), 0)
      END, e.mode, e.source, e.reason, e.period_start, now()
    FROM commercial.entitlement_kind k CROSS JOIN LATERAL commercial.effective(t, k.key) e ORDER BY k.key;
END
$$;
REVOKE ALL ON FUNCTION app.entitlements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.entitlements() TO mr_app;

-- ---- enforcement and metering ----------------------------------------------------------------------------------------------
-- Seats and connectors: counted under a lock, so two requests at the limit cannot both pass.
CREATE FUNCTION commercial.count_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  key text := TG_ARGV[0];
  e record;
  have bigint;
BEGIN
  SELECT * INTO e FROM commercial.effective(NEW.tenant_id, key);
  IF e.mode <> 'hard' OR e.limit_value IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial:' || NEW.tenant_id || ':' || key, 0));
  IF key = 'seats' THEN
    -- a seat is a person: service accounts (API clients, workers) take none
    IF EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = (to_jsonb(NEW) ->> 'principal_id')::uuid AND p.kind = 'service') THEN
      RETURN NEW;
    END IF;
    SELECT count(*) INTO have FROM app.membership m WHERE m.tenant_id = NEW.tenant_id AND m.status IN ('invited', 'active') AND m.id <> NEW.id
      AND NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id AND p.kind = 'service');
  ELSE
    SELECT count(*) INTO have FROM app.integration_installation i WHERE i.tenant_id = NEW.tenant_id AND i.state <> 'decommissioned' AND i.id <> NEW.id;
  END IF;
  IF have >= e.limit_value THEN
    RAISE EXCEPTION 'quota: % limit reached (%)', key, e.reason USING ERRCODE = '53400';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER zz_commercial_seats BEFORE INSERT ON app.membership FOR EACH ROW
  WHEN (NEW.status IN ('invited', 'active')) EXECUTE FUNCTION commercial.count_guard('seats');
CREATE TRIGGER zz_commercial_seats_again BEFORE UPDATE OF status ON app.membership FOR EACH ROW
  WHEN (NEW.status IN ('invited', 'active') AND OLD.status NOT IN ('invited', 'active')) EXECUTE FUNCTION commercial.count_guard('seats');
CREATE TRIGGER zz_commercial_connectors BEFORE INSERT ON app.integration_installation FOR EACH ROW
  WHEN (NEW.state <> 'decommissioned') EXECUTE FUNCTION commercial.count_guard('connectors');

-- One event per proving row. Adds to the period counter unless a reservation already did.
CREATE FUNCTION commercial.record_usage(p_tenant uuid, p_meter text, p_quantity bigint, p_source text, p_count boolean,
  p_at timestamptz DEFAULT now()) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE added uuid;
BEGIN
  IF p_quantity = 0 THEN RETURN; END IF;
  INSERT INTO app.usage_event (tenant_id, meter, quantity, source, occurred_at) VALUES (p_tenant, p_meter, p_quantity, p_source, p_at)
    ON CONFLICT (tenant_id, meter, source) DO NOTHING RETURNING id INTO added;
  IF added IS NOT NULL AND p_count THEN
    INSERT INTO app.usage_counter AS c (tenant_id, entitlement, period_start, used)
    VALUES (p_tenant, p_meter, (SELECT e.period_start FROM commercial.effective(p_tenant, p_meter) e), p_quantity)
    ON CONFLICT (tenant_id, entitlement, period_start) DO UPDATE SET used = c.used + excluded.used;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION commercial.record_usage(uuid, text, bigint, text, boolean, timestamptz) FROM PUBLIC;

-- A model task reserves its allowance as it is queued. Over a hard limit it is recorded as denied, not lost and not an error:
-- the message stays and a person can handle it.
CREATE FUNCTION commercial.ai_reserve() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  src text := NEW.task || ':' || NEW.receipt_id;
  e record;
  ok boolean;
BEGIN
  SELECT * INTO e FROM commercial.effective(NEW.tenant_id, 'ai_tasks');
  INSERT INTO app.usage_reservation (tenant_id, entitlement, source, period_start)
    VALUES (NEW.tenant_id, 'ai_tasks', src, e.period_start) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN NEW; END IF; -- already counted: a repeated insert that the task table will refuse
  INSERT INTO app.usage_counter (tenant_id, entitlement, period_start) VALUES (NEW.tenant_id, 'ai_tasks', e.period_start)
    ON CONFLICT DO NOTHING;
  UPDATE app.usage_counter c SET used = c.used + 1
   WHERE c.tenant_id = NEW.tenant_id AND c.entitlement = 'ai_tasks' AND c.period_start = e.period_start
     AND (e.mode <> 'hard' OR e.limit_value IS NULL OR c.used < e.limit_value);
  ok := FOUND;
  IF NOT ok THEN
    UPDATE app.usage_reservation SET state = 'refused' WHERE tenant_id = NEW.tenant_id AND entitlement = 'ai_tasks' AND source = src;
    NEW.status := 'denied';
    NEW.outcome := 'quota_exhausted';
    NEW.finished_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER zz_commercial_ai BEFORE INSERT ON app.ai_task FOR EACH ROW
  WHEN (NEW.status = 'queued') EXECUTE FUNCTION commercial.ai_reserve();

CREATE FUNCTION commercial.ai_finished() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  src text := NEW.task || ':' || NEW.receipt_id;
  r app.usage_reservation;
BEGIN
  SELECT * INTO r FROM app.usage_reservation x
   WHERE x.tenant_id = NEW.tenant_id AND x.entitlement = 'ai_tasks' AND x.source = src FOR UPDATE;
  IF r.source IS NOT NULL THEN
    -- a failed task gives its place back; one that is run again and succeeds takes it again
    IF r.state = 'reserved' AND NEW.status <> 'succeeded' THEN
      UPDATE app.usage_counter c SET used = c.used - 1
       WHERE c.tenant_id = r.tenant_id AND c.entitlement = r.entitlement AND c.period_start = r.period_start;
    ELSIF r.state IN ('released', 'refused') AND NEW.status = 'succeeded' THEN
      UPDATE app.usage_counter c SET used = c.used + 1
       WHERE c.tenant_id = r.tenant_id AND c.entitlement = r.entitlement AND c.period_start = r.period_start;
    END IF;
    IF r.state <> 'consumed' THEN
      UPDATE app.usage_reservation x SET state = CASE WHEN NEW.status = 'succeeded' THEN 'consumed'
          WHEN r.state = 'refused' THEN 'refused' ELSE 'released' END
       WHERE x.tenant_id = r.tenant_id AND x.entitlement = r.entitlement AND x.source = r.source;
    END IF;
  END IF;
  IF NEW.status = 'succeeded' THEN
    -- dated when the task was asked for, so that it falls in the period its place was counted in
    PERFORM commercial.record_usage(NEW.tenant_id, 'ai_tasks', 1, src, false, NEW.created_at);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER zz_commercial_ai_done AFTER UPDATE OF status ON app.ai_task FOR EACH ROW
  WHEN (NEW.status IN ('succeeded', 'failed', 'denied') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION commercial.ai_finished();

CREATE FUNCTION commercial.meter_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_ARGV[0] = 'ai_tokens' THEN -- measured for cost comparison, not sold
    PERFORM commercial.record_usage(NEW.tenant_id, 'ai_input_tokens', coalesce(NEW.input_tokens, 0), NEW.id::text, false);
    PERFORM commercial.record_usage(NEW.tenant_id, 'ai_output_tokens', coalesce(NEW.output_tokens, 0), NEW.id::text, false);
  ELSE
    PERFORM commercial.record_usage(NEW.tenant_id, TG_ARGV[0], 1, NEW.id::text, true);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER zz_commercial_received AFTER INSERT ON app.inbound_receipt FOR EACH ROW
  EXECUTE FUNCTION commercial.meter_row('messages_received');
CREATE TRIGGER zz_commercial_sent AFTER UPDATE OF state ON app.operation FOR EACH ROW
  WHEN (NEW.operation = 'support.message_send' AND NEW.state = 'succeeded' AND OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION commercial.meter_row('messages_sent');
-- the other way a reply leaves: an approved draft is a message sent, whichever path carried it
CREATE TRIGGER zz_commercial_action_sent AFTER UPDATE OF state ON app.action FOR EACH ROW
  WHEN (NEW.state = 'succeeded' AND OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION commercial.meter_row('messages_sent');
CREATE TRIGGER zz_commercial_runs AFTER UPDATE OF state ON app.workflow_run FOR EACH ROW
  WHEN (NEW.state = 'succeeded' AND OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION commercial.meter_row('workflow_runs');
CREATE TRIGGER zz_commercial_tokens AFTER UPDATE OF outcome ON app.ai_attempt FOR EACH ROW
  WHEN (NEW.outcome IS NOT NULL AND OLD.outcome IS NULL) EXECUTE FUNCTION commercial.meter_row('ai_tokens');

CREATE FUNCTION commercial.correct_usage(p_operator uuid, p_tenant uuid, p_event uuid, p_delta bigint, p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  o app.usage_event;
  made uuid;
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  SELECT * INTO o FROM app.usage_event x WHERE x.tenant_id = p_tenant AND x.id = p_event AND x.corrects IS NULL FOR UPDATE;
  IF NOT FOUND OR p_delta = 0 OR coalesce(length(btrim(p_reason)), 0) < 10 THEN
    RAISE EXCEPTION 'usage: name an original event, a change and why' USING ERRCODE = '22023';
  END IF;
  IF o.quantity + p_delta + coalesce((SELECT sum(c.quantity) FROM app.usage_event c WHERE c.tenant_id = p_tenant AND c.corrects = p_event), 0) < 0 THEN
    RAISE EXCEPTION 'usage: a correction cannot take an event below nothing' USING ERRCODE = '22023';
  END IF;
  -- counted in the period of the original, not of the correction
  INSERT INTO app.usage_event (tenant_id, meter, quantity, source, occurred_at, corrects, reason, actor)
  VALUES (p_tenant, o.meter, p_delta, 'correction:' || gen_random_uuid(), o.occurred_at, o.id, p_reason, p_operator) RETURNING id INTO made;
  UPDATE app.usage_counter c SET used = c.used + p_delta WHERE c.tenant_id = p_tenant AND c.entitlement = o.meter
    AND c.period_start = (SELECT max(m.period_start) FROM app.usage_counter m WHERE m.tenant_id = p_tenant AND m.entitlement = o.meter
                          AND m.period_start <= o.occurred_at);
  RETURN made;
END
$$;
REVOKE ALL ON FUNCTION commercial.correct_usage(uuid, uuid, uuid, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commercial.correct_usage(uuid, uuid, uuid, bigint, text) TO mr_platform;

-- The intake stores a provider's message only for a payment that exists; it holds no payment secret and decides nothing.
CREATE FUNCTION commercial.receive_event(p_provider text, p_event text, p_payment uuid, p_body bytea, p_signature text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM commercial.payment p WHERE p.id = p_payment AND p.provider = p_provider)
     OR (SELECT count(*) FROM commercial.provider_event e WHERE e.payment_id = p_payment) >= 50 THEN
    RETURN false;
  END IF;
  -- keyed with the body too, so that a forged copy cannot take the real event's place
  INSERT INTO commercial.provider_event (provider, event_id, payment_id, body, signature)
  VALUES (p_provider, left(p_event, 130) || ':' || left(encode(sha256(p_body), 'hex'), 32), p_payment, p_body, p_signature)
  ON CONFLICT DO NOTHING;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION commercial.receive_event(text, text, uuid, bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commercial.receive_event(text, text, uuid, bytea, text) TO mr_ingress;

-- The next boundary after a moment, counted from the anchor so that the 31st does not drift to the 28th.
CREATE FUNCTION commercial.boundary_after(p_anchor timestamptz, p_billing text, p_after timestamptz) RETURNS timestamptz
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE
  step integer := CASE p_billing WHEN 'year' THEN 12 ELSE 1 END;
  n integer := 1;
  at timestamptz;
BEGIN
  LOOP
    at := ((p_anchor AT TIME ZONE 'UTC') + make_interval(months => n * step)) AT TIME ZONE 'UTC';
    EXIT WHEN at > p_after;
    n := n + 1;
  END LOOP;
  RETURN at;
END
$$;
GRANT EXECUTE ON FUNCTION commercial.boundary_after(timestamptz, text, timestamptz) TO mr_platform, mr_maintenance;
GRANT EXECUTE ON FUNCTION commercial.actor(uuid) TO mr_platform, mr_maintenance;

GRANT USAGE ON SCHEMA app TO mr_platform;

-- ---- evidence (Phase 19) ---------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('commercial.plan', 'governance', 'human_assertion', '{key,version}', NULL, NULL, NULL,
    '{currency,billing,amount_minor,state,created_by,approved_by}', '{name}'),
  ('commercial.account', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL, '{country,auto_finalize,created_by}', '{legal_name,billing_email}'),
  ('commercial.subscription', 'governance', 'system_record', '{seq}', NULL, NULL, 'at',
    '{subscription_id,from_state,to_state,plan_key,plan_version}', '{reason}'),
  ('commercial.grant', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
    '{entitlement,limit_value,starts_at,ends_at,requested_by,approved_by,revoked_at,revoked_by}', '{reason}'),
  ('commercial.invoice', 'governance', 'system_record', '{id}', NULL, NULL, NULL, '{number,state,currency,total_minor,finalized_by}', '{}'),
  ('commercial.credit', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL, '{invoice_id,amount_minor,requested_by,approved_by}', '{reason}'),
  ('commercial.payment', 'governance', 'provider_assertion', '{id}', NULL, NULL, NULL,
    '{invoice_id,provider,amount_minor,currency,state,operator}', '{provider_ref,note}');

DO $$
DECLARE x record;
BEGIN
  FOR x IN SELECT * FROM (VALUES ('commercial.plan', 'plan'), ('commercial.account', 'account'),
    ('commercial.subscription_event', 'subscription'), ('commercial.entitlement_grant', 'grant'), ('commercial.invoice', 'invoice'),
    ('commercial.credit_note', 'credit'), ('commercial.payment', 'payment')) AS v (tbl, name) LOOP
    EXECUTE format('CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION ledger.capture(%L)',
      x.tbl, 'commercial.' || x.name);
    UPDATE ledger.producer SET source = x.tbl::regclass WHERE code = 'commercial.' || x.name;
  END LOOP;
END
$$;

COMMIT;
