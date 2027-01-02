-- migration: 002_prices_notices_events
-- domain: commercial
-- purpose: Phase 28. Per-seat and tiered prices, the peak count they are billed on, notices to the paying customer, and
--   commercial events for other parts of the platform.
-- compatibility: expand
-- recovery: forward-only: disable the zz_commercial_peak triggers and the announce triggers
-- tenant-impact: medium
-- security-review: not yet reviewed. The announce and peak functions are SECURITY DEFINER and keyed by the firing row's tenant.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires 001_commercial. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE commercial.plan_price (
  plan_key     text    NOT NULL,
  plan_version integer NOT NULL,
  entitlement  text    NOT NULL REFERENCES commercial.entitlement_kind (key),
  model        text    NOT NULL CHECK (model IN ('graduated', 'volume')),
  tiers        jsonb   NOT NULL, -- [{"upTo": 5, "unitMinor": 0}, {"upTo": null, "unitMinor": 900, "flatMinor": 0}]
  PRIMARY KEY (plan_key, plan_version, entitlement),
  FOREIGN KEY (plan_key, plan_version) REFERENCES commercial.plan (key, version)
);

CREATE TABLE app.usage_peak ( -- the most there were of something at once in a period
  tenant_id    uuid        NOT NULL,
  entitlement  text        NOT NULL,
  period_start timestamptz NOT NULL,
  peak         bigint      NOT NULL,
  PRIMARY KEY (tenant_id, entitlement, period_start)
);

CREATE TABLE commercial.outbox ( -- written with the change; the worker publishes it on the event bus
  id             uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  type           text        NOT NULL,
  aggregate_type text        NOT NULL,
  aggregate_id   uuid        NOT NULL,
  data           jsonb       NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  published_at   timestamptz
);
CREATE INDEX outbox_waiting ON commercial.outbox (tenant_id, created_at) WHERE published_at IS NULL;

CREATE TABLE commercial.notice ( -- to the paying customer: shown on screen, and sent to the mail gateway if one is set
  id              uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  key             text        NOT NULL CHECK (length(key) <= 120), -- one notice per thing that happened
  title           text        NOT NULL CHECK (length(title) <= 200),
  body            text        NOT NULL CHECK (length(body) <= 1000),
  state           text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sent', 'failed')),
  attempts        integer     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz, -- accepted by the gateway; not proof that anyone received it
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key)
);
CREATE INDEX notice_waiting ON commercial.notice (next_attempt_at) WHERE state = 'pending';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app.usage_peak', 'commercial.outbox', 'commercial.notice'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY platform_side ON %s TO mr_platform, mr_maintenance USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT ON %s TO mr_platform, mr_maintenance', t);
  END LOOP;
END
$$;
CREATE POLICY tenant_read ON commercial.notice FOR SELECT TO mr_app USING (tenant_id = app.current_tenant()
  AND app.current_principal() IS NOT NULL AND app.authz_holds(app.current_principal(), 'commercial.read'));
GRANT SELECT ON commercial.notice, commercial.plan_price TO mr_app;
-- the publisher acts for one workspace and no person
CREATE POLICY publisher ON commercial.outbox TO mr_app USING (tenant_id = app.current_tenant() AND app.current_principal() IS NULL)
  WITH CHECK (tenant_id = app.current_tenant() AND app.current_principal() IS NULL);
GRANT SELECT, UPDATE (published_at) ON commercial.outbox TO mr_app;
GRANT SELECT, INSERT ON commercial.plan_price TO mr_platform;
GRANT SELECT ON commercial.plan_price TO mr_maintenance;
GRANT INSERT ON commercial.notice TO mr_maintenance;
GRANT UPDATE (state, attempts, next_attempt_at, sent_at) ON commercial.notice TO mr_maintenance;

RESET ROLE;

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('commercial.subscription_changed', 1, 'commercial', 'domain', 'confidential', 'mr_app'),
  ('commercial.invoice_changed', 1, 'commercial', 'domain', 'confidential', 'mr_app'),
  ('commercial.entitlement_exhausted', 1, 'commercial', 'domain', 'internal', 'mr_app');

CREATE FUNCTION commercial.tiers_ok(p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE
  t     jsonb;
  n     integer := 0;
  below numeric := 0;
BEGIN
  IF jsonb_typeof(p) <> 'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 20 THEN RETURN false; END IF;
  FOR t IN SELECT * FROM jsonb_array_elements(p) LOOP
    n := n + 1;
    IF coalesce(t ->> 'unitMinor', '') !~ '^[0-9]{1,15}$' OR coalesce(t ->> 'flatMinor', '0') !~ '^[0-9]{1,15}$' THEN RETURN false; END IF;
    IF n = jsonb_array_length(p) THEN
      IF t ->> 'upTo' IS NOT NULL THEN RETURN false; END IF; -- the last tier is open
    ELSIF coalesce(t ->> 'upTo', '') !~ '^[0-9]{1,15}$' OR (t ->> 'upTo')::numeric <= below THEN
      RETURN false;
    ELSE
      below := (t ->> 'upTo')::numeric;
    END IF;
  END LOOP;
  RETURN true;
END
$$;

CREATE FUNCTION commercial.price_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR NOT EXISTS (SELECT 1 FROM commercial.plan p
       WHERE p.key = NEW.plan_key AND p.version = NEW.plan_version AND p.state = 'draft') THEN
    RAISE EXCEPTION 'plan: prices are written while it is a draft and never changed' USING ERRCODE = '55000';
  END IF;
  IF NOT commercial.tiers_ok(NEW.tiers) THEN
    RAISE EXCEPTION 'plan: tiers rise, the last has no upper bound, and prices are whole minor units' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM commercial.plan_limit l WHERE l.plan_key = NEW.plan_key AND l.plan_version = NEW.plan_version
             AND l.entitlement = NEW.entitlement AND l.overage_minor > 0) THEN
    RAISE EXCEPTION 'plan: charge this by tiers or by overage, not both' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.plan_price FOR EACH ROW EXECUTE FUNCTION commercial.price_guard();

-- ---- what is billed per seat or by tier ----------------------------------------------------------------------------------
CREATE FUNCTION commercial.current_count(p_tenant uuid, p_key text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog AS $$
  SELECT CASE p_key
    WHEN 'seats' THEN (SELECT count(*) FROM app.membership m WHERE m.tenant_id = p_tenant AND m.status IN ('invited', 'active')
                       AND NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id AND p.kind = 'service'))
    ELSE (SELECT count(*) FROM app.integration_installation i WHERE i.tenant_id = p_tenant AND i.state <> 'decommissioned') END
$$;
REVOKE ALL ON FUNCTION commercial.current_count(uuid, text) FROM PUBLIC;

CREATE FUNCTION commercial.billable_quantity(p_tenant uuid, p_key text, p_from timestamptz, p_to timestamptz) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN (SELECT k.kind FROM commercial.entitlement_kind k WHERE k.key = p_key) = 'count'
    -- with no change in the period the peak is what there is
    THEN coalesce((SELECT p.peak FROM app.usage_peak p WHERE p.tenant_id = p_tenant AND p.entitlement = p_key AND p.period_start = p_from),
                  commercial.current_count(p_tenant, p_key))
    ELSE coalesce((SELECT sum(u.quantity) FROM app.usage_event u WHERE u.tenant_id = p_tenant AND u.meter = p_key
                   AND u.occurred_at >= p_from AND u.occurred_at < p_to), 0)::bigint END
$$;
REVOKE ALL ON FUNCTION commercial.billable_quantity(uuid, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commercial.billable_quantity(uuid, text, timestamptz, timestamptz) TO mr_maintenance;

CREATE FUNCTION commercial.track_peak() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  key  text := TG_ARGV[0];
  now_ bigint := commercial.current_count(NEW.tenant_id, key);
  -- after a removal there was one more, a moment ago
  high bigint := now_ + CASE WHEN TG_OP = 'UPDATE'
    AND (to_jsonb(NEW) ->> TG_ARGV[1]) = ANY (string_to_array(TG_ARGV[2], ','))
    AND NOT (to_jsonb(OLD) ->> TG_ARGV[1]) = ANY (string_to_array(TG_ARGV[2], ','))
    -- a service account never held a seat, so removing one leaves no seat that "was there a moment ago"
    AND NOT EXISTS (SELECT 1 FROM identity.principal p WHERE key = 'seats' AND p.kind = 'service'
                    AND p.id = (to_jsonb(NEW) ->> 'principal_id')::uuid) THEN 1 ELSE 0 END;
BEGIN
  INSERT INTO app.usage_peak AS p (tenant_id, entitlement, period_start, peak)
  VALUES (NEW.tenant_id, key, (SELECT e.period_start FROM commercial.effective(NEW.tenant_id, key) e), high)
  ON CONFLICT (tenant_id, entitlement, period_start) DO UPDATE SET peak = greatest(p.peak, excluded.peak);
  RETURN NULL;
END
$$;
CREATE TRIGGER zz_commercial_peak AFTER INSERT ON app.membership FOR EACH ROW
  EXECUTE FUNCTION commercial.track_peak('seats', 'status', 'suspended,revoked');
CREATE TRIGGER zz_commercial_peak_change AFTER UPDATE OF status ON app.membership FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION commercial.track_peak('seats', 'status', 'suspended,revoked');
CREATE TRIGGER zz_commercial_peak AFTER INSERT ON app.integration_installation FOR EACH ROW
  EXECUTE FUNCTION commercial.track_peak('connectors', 'state', 'decommissioned');
CREATE TRIGGER zz_commercial_peak_change AFTER UPDATE OF state ON app.integration_installation FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state AND NEW.state = 'decommissioned')
  EXECUTE FUNCTION commercial.track_peak('connectors', 'state', 'decommissioned');

-- ---- events and notices, written with the change that causes them ----------------------------------------------------------
CREATE FUNCTION commercial.notify(p_tenant uuid, p_key text, p_title text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO commercial.notice (tenant_id, key, title, body) VALUES (p_tenant, p_key, p_title, p_body) ON CONFLICT DO NOTHING
$$;
REVOKE ALL ON FUNCTION commercial.notify(uuid, text, text, text) FROM PUBLIC;

CREATE FUNCTION commercial.announce_subscription() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  title text;
  body  text;
BEGIN
  INSERT INTO commercial.outbox (tenant_id, type, aggregate_type, aggregate_id, data)
  VALUES (NEW.tenant_id, 'commercial.subscription_changed', 'subscription', NEW.subscription_id,
    jsonb_build_object('subscriptionId', NEW.subscription_id, 'state', NEW.to_state, 'planKey', NEW.plan_key,
      'planVersion', NEW.plan_version::text));
  IF NEW.from_state IS NOT DISTINCT FROM NEW.to_state THEN
    title := 'Your plan changed'; body := 'Your subscription is now on the plan "' || NEW.plan_key || '".';
  ELSE
    CASE NEW.to_state
      WHEN 'trialing' THEN title := 'Your trial has started'; body := 'Your trial of the plan "' || NEW.plan_key || '" has started.';
      WHEN 'active' THEN title := 'Your subscription is active'; body := 'Your subscription is active.';
      WHEN 'suspended' THEN title := 'Your subscription is suspended';
        body := 'An invoice is overdue. No new members, connectors or AI tasks can be added until it is paid. '
          || 'Messages still arrive and you can still read your data.';
      WHEN 'cancelled' THEN title := 'Your subscription is cancelled'; body := 'Your subscription has ended.';
      WHEN 'expired' THEN title := 'Your subscription has expired'; body := 'Your subscription ended unpaid.';
      ELSE title := NULL; -- past due is followed at once by suspension; waiting for payment is told by the invoice
    END CASE;
  END IF;
  IF title IS NOT NULL THEN
    PERFORM commercial.notify(NEW.tenant_id, 'subscription:' || NEW.seq, title, body);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT ON commercial.subscription_event FOR EACH ROW EXECUTE FUNCTION commercial.announce_subscription();

CREATE FUNCTION commercial.announce_invoice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.number IS NULL THEN RETURN NULL; END IF; -- a draft that was thrown away was never announced
  INSERT INTO commercial.outbox (tenant_id, type, aggregate_type, aggregate_id, data)
  VALUES (NEW.tenant_id, 'commercial.invoice_changed', 'invoice', NEW.id,
    jsonb_build_object('invoiceId', NEW.id, 'number', NEW.number, 'state', NEW.state, 'currency', NEW.currency,
      'totalMinor', NEW.total_minor::text));
  IF NEW.state = 'open' THEN
    PERFORM commercial.notify(NEW.tenant_id, 'invoice_issued:' || NEW.id, 'Invoice ' || NEW.number,
      'Invoice ' || NEW.number || ' is due on ' || NEW.due_on
      || '. Your subscription is suspended from the day after if it is unpaid. Download it from the Subscription screen to see the amount.');
  ELSIF NEW.state = 'paid' THEN
    PERFORM commercial.notify(NEW.tenant_id, 'invoice_paid:' || NEW.id, 'Invoice ' || NEW.number || ' is paid', 'Thank you.');
  ELSE
    PERFORM commercial.notify(NEW.tenant_id, 'invoice_void:' || NEW.id, 'Invoice ' || NEW.number || ' was cancelled', 'Nothing is owed on it.');
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER UPDATE ON commercial.invoice FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION commercial.announce_invoice();

CREATE FUNCTION commercial.announce_exhausted() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE mark text := 'exhausted:' || NEW.entitlement || ':' || NEW.period_start;
BEGIN
  IF EXISTS (SELECT 1 FROM commercial.notice n WHERE n.tenant_id = NEW.tenant_id AND n.key = mark) THEN RETURN NULL; END IF;
  INSERT INTO commercial.outbox (tenant_id, type, aggregate_type, aggregate_id, data)
  VALUES (NEW.tenant_id, 'commercial.entitlement_exhausted', 'entitlement', NEW.tenant_id,
    jsonb_build_object('entitlement', NEW.entitlement, 'periodStart', to_char(NEW.period_start AT TIME ZONE 'UTC', 'YYYY-MM-DD')));
  PERFORM commercial.notify(NEW.tenant_id, mark, 'An allowance is used up',
    'The allowance "' || NEW.entitlement || '" for this period is used up. Further AI tasks are not run.');
  RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER UPDATE OF state ON app.usage_reservation FOR EACH ROW WHEN (NEW.state = 'refused')
  EXECUTE FUNCTION commercial.announce_exhausted();

-- ---- a downloaded invoice names who it is for; the account record itself stays closed to workspaces -----------------------
CREATE FUNCTION app.invoice_header(p_invoice uuid) RETURNS TABLE (number text, state text, currency text, total_minor bigint,
  issued_at timestamptz, due_on date, period_start timestamptz, period_end timestamptz, legal_name text, country text,
  billing_email text, paid_minor bigint, credited_minor bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('commercial.read');
  RETURN QUERY
    SELECT i.number, i.state, i.currency, i.total_minor, i.finalized_at, i.due_on, i.period_start, i.period_end,
      a.legal_name, a.country::text, a.billing_email,
      coalesce((SELECT sum(p.amount_minor) FROM commercial.payment p WHERE p.invoice_id = i.id AND p.state = 'confirmed'), 0)::bigint,
      coalesce((SELECT sum(c.amount_minor) FROM commercial.credit_note c WHERE c.invoice_id = i.id AND c.approved_by IS NOT NULL), 0)::bigint
    FROM commercial.invoice i JOIN commercial.account a ON a.id = i.account_id
    WHERE i.id = p_invoice AND i.tenant_id = app.current_tenant() AND i.number IS NOT NULL;
END
$$;
REVOKE ALL ON FUNCTION app.invoice_header(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invoice_header(uuid) TO mr_app;

COMMIT;
