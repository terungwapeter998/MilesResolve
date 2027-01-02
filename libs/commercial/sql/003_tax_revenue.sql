-- migration: 003_tax_revenue
-- domain: commercial
-- purpose: Phase 28. Tax calculated at finalisation from approved rates, and revenue recognised over the service period.
--   No rate is shipped. Without an approved rate for a customer's country, an invoice with an amount cannot be finalised.
-- compatibility: expand
-- recovery: forward-only: drop the tax and recognise triggers
-- tenant-impact: medium
-- security-review: not yet reviewed. The tax and recognition functions are SECURITY DEFINER and work from the firing invoice.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires 001 and 002. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE commercial.tax_rate ( -- one rate per country in force at a time; 7.5% is 75000
  id           uuid    NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  country      text    NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  name         text    NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  rate_ppm     integer NOT NULL CHECK (rate_ppm BETWEEN 0 AND 1000000),
  starts_on    date    NOT NULL,
  requested_by uuid    NOT NULL,
  approved_by  uuid,
  UNIQUE (country, starts_on)
);

CREATE TABLE commercial.seller ( -- who the invoices are from
  only_row   boolean     PRIMARY KEY DEFAULT true CHECK (only_row),
  legal_name text        NOT NULL CHECK (length(btrim(legal_name)) BETWEEN 2 AND 200),
  address    text        NOT NULL CHECK (length(btrim(address)) BETWEEN 5 AND 300),
  tax_id     text        CHECK (length(tax_id) <= 60),
  operator   uuid        NOT NULL,
  db_user    text        NOT NULL DEFAULT session_user,
  at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE commercial.account
  ADD COLUMN tax_treatment text NOT NULL DEFAULT 'standard' CHECK (tax_treatment IN ('standard', 'exempt', 'reverse_charge')),
  ADD COLUMN tax_id text CHECK (length(tax_id) <= 60),
  ADD COLUMN tax_note text CHECK (length(tax_note) <= 300),
  ADD CONSTRAINT account_tax_evidence CHECK (tax_treatment = 'standard' OR coalesce(length(btrim(tax_note)), 0) >= 10);

ALTER TABLE commercial.invoice
  ADD COLUMN tax_minor bigint NOT NULL DEFAULT 0 CHECK (tax_minor >= 0), -- included in total_minor
  ADD COLUMN tax_status text CHECK (tax_status IN ('taxed', 'exempt', 'reverse_charge', 'nothing_due')),
  ADD COLUMN tax_name text,
  ADD COLUMN tax_ppm integer,
  ADD COLUMN tax_country text,
  ADD COLUMN customer_tax_id text;

ALTER TABLE commercial.credit_note ADD COLUMN tax_minor bigint NOT NULL DEFAULT 0; -- the tax part of the credited amount

CREATE TABLE commercial.revenue_entry ( -- revenue without tax, by the month it is earned; only ever added to
  id         uuid   NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id  uuid   NOT NULL,
  invoice_id uuid   NOT NULL,
  source     text   NOT NULL CHECK (source IN ('invoice', 'credit', 'void')),
  source_id  uuid   NOT NULL,
  month      date   NOT NULL,
  currency   text   NOT NULL,
  amount_minor bigint NOT NULL,
  UNIQUE (source, source_id, month),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES commercial.invoice (tenant_id, id)
);
CREATE INDEX revenue_month ON commercial.revenue_entry (month, currency);

ALTER TABLE commercial.revenue_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE commercial.revenue_entry FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_side ON commercial.revenue_entry TO mr_platform, mr_maintenance USING (true) WITH CHECK (true);
GRANT SELECT ON commercial.revenue_entry, commercial.tax_rate, commercial.seller TO mr_platform, mr_maintenance;
GRANT INSERT ON commercial.tax_rate, commercial.seller TO mr_platform;
GRANT UPDATE (approved_by) ON commercial.tax_rate TO mr_platform;
GRANT UPDATE (legal_name, address, tax_id, operator) ON commercial.seller TO mr_platform;
GRANT UPDATE (tax_treatment, tax_id, tax_note, changed_by) ON commercial.account TO mr_platform;

RESET ROLE;

CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON commercial.tax_rate FOR EACH ROW EXECUTE FUNCTION commercial.two_person_guard();
CREATE TRIGGER operator_record BEFORE INSERT OR UPDATE ON commercial.seller FOR EACH ROW EXECUTE FUNCTION events.operator_record();

-- ---- tax ------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION commercial.rate_in_force(p_country text) RETURNS commercial.tax_rate LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog AS $$
  SELECT r FROM commercial.tax_rate r WHERE r.country = p_country AND r.approved_by IS NOT NULL AND r.starts_on <= current_date
  ORDER BY r.starts_on DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION commercial.rate_in_force(text) FROM PUBLIC;

CREATE FUNCTION commercial.tax_ready(p_invoice uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog AS $$
  SELECT i.total_minor = 0 OR a.tax_treatment <> 'standard' OR (commercial.rate_in_force(a.country)).id IS NOT NULL
  FROM commercial.invoice i JOIN commercial.account a ON a.id = i.account_id WHERE i.id = p_invoice
$$;
REVOKE ALL ON FUNCTION commercial.tax_ready(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commercial.tax_ready(uuid) TO mr_maintenance, mr_platform;

-- Runs after "guard" (triggers fire by name), which has checked that the draft's total equals its lines. Prices exclude tax.
-- The rate is the one in force on the day of issue, applied to the invoice's subtotal, a half unit going up.
CREATE FUNCTION commercial.apply_tax() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  a commercial.account;
  r commercial.tax_rate;
BEGIN
  IF OLD.total_minor = 0 THEN
    NEW.tax_status := 'nothing_due';
    RETURN NEW;
  END IF;
  SELECT * INTO a FROM commercial.account x WHERE x.id = OLD.account_id;
  NEW.tax_country := a.country;
  NEW.customer_tax_id := a.tax_id;
  IF a.tax_treatment <> 'standard' THEN
    NEW.tax_status := a.tax_treatment;
    RETURN NEW;
  END IF;
  r := commercial.rate_in_force(a.country);
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'invoice: no approved tax rate for %', a.country USING ERRCODE = '55000';
  END IF;
  NEW.tax_status := 'taxed';
  NEW.tax_name := r.name;
  NEW.tax_ppm := r.rate_ppm;
  NEW.tax_minor := floor((OLD.total_minor::numeric * r.rate_ppm + 500000) / 1000000)::bigint;
  IF NEW.tax_minor > 0 THEN
    INSERT INTO commercial.invoice_line (tenant_id, invoice_id, line, kind, description, quantity, unit_minor, amount_minor, provenance)
    SELECT OLD.tenant_id, OLD.id, max(l.line) + 1, 'tax', r.name || ' at ' || trim_scale(r.rate_ppm::numeric / 10000) || '%', 1,
      NEW.tax_minor, NEW.tax_minor, jsonb_build_object('rate', r.id, 'ppm', r.rate_ppm, 'on', OLD.total_minor, 'country', a.country)
    FROM commercial.invoice_line l WHERE l.invoice_id = OLD.id;
    NEW.total_minor := OLD.total_minor + NEW.tax_minor;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER tax BEFORE UPDATE ON commercial.invoice FOR EACH ROW WHEN (OLD.state = 'draft' AND NEW.state IN ('open', 'paid'))
  EXECUTE FUNCTION commercial.apply_tax();

CREATE FUNCTION commercial.credit_tax() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- the tax on everything credited so far, less what earlier credits already took: rounding each one separately drifts,
  -- and an invoice credited in full would not give back exactly its tax
  SELECT floor(((NEW.amount_minor + c.amount)::numeric * i.tax_minor * 2 + i.total_minor) / (i.total_minor::numeric * 2))::bigint - c.tax
    INTO NEW.tax_minor FROM commercial.invoice i,
      LATERAL (SELECT coalesce(sum(n.amount_minor), 0)::bigint AS amount, coalesce(sum(n.tax_minor), 0)::bigint AS tax
               FROM commercial.credit_note n WHERE n.invoice_id = i.id AND n.id <> NEW.id AND n.approved_by IS NOT NULL) c
    WHERE i.id = NEW.invoice_id AND i.total_minor > 0;
  RETURN NEW;
END
$$;
-- after "guard", which has checked the approval
CREATE TRIGGER tax BEFORE UPDATE ON commercial.credit_note FOR EACH ROW WHEN (OLD.approved_by IS NULL AND NEW.approved_by IS NOT NULL)
  EXECUTE FUNCTION commercial.credit_tax();

-- ---- recognition ------------------------------------------------------------------------------------------------------------
-- A flat fee is earned evenly by time over the period it pays for; an upgrade's difference over what was left of the period;
-- per-seat, tiered and overage charges at the end of the period they measured. Months are UTC. Cumulative rounding, so that
-- the months of a line add up to the line exactly.
CREATE FUNCTION commercial.schedule(p_invoice uuid) RETURNS TABLE (month date, amount bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH line AS (
    SELECT l.line, l.amount_minor::numeric AS amount,
      CASE l.kind WHEN 'plan' THEN (l.provenance ->> 'from')::timestamptz WHEN 'proration' THEN (l.provenance ->> 'at')::timestamptz
        -- a renewal bills the period that ended where it starts; a final invoice bills its own period
        ELSE CASE i.reason WHEN 'final' THEN i.period_end ELSE i.period_start END - interval '1 second' END AS a,
      CASE l.kind WHEN 'plan' THEN (l.provenance ->> 'to')::timestamptz WHEN 'proration' THEN i.period_end
        ELSE CASE i.reason WHEN 'final' THEN i.period_end ELSE i.period_start END END AS b
    FROM commercial.invoice_line l JOIN commercial.invoice i ON i.id = l.invoice_id
    WHERE l.invoice_id = p_invoice AND l.kind <> 'tax'),
  part AS (
    SELECT line.line, m::date AS month,
      floor((line.amount * extract(epoch FROM least(line.b, (m + interval '1 month') AT TIME ZONE 'UTC') - line.a)
        * 2 + extract(epoch FROM line.b - line.a)) / (extract(epoch FROM line.b - line.a) * 2)) AS upto
    FROM line CROSS JOIN LATERAL generate_series(date_trunc('month', line.a AT TIME ZONE 'UTC'),
      date_trunc('month', (line.b - interval '1 microsecond') AT TIME ZONE 'UTC'), interval '1 month') AS m
    WHERE line.b > line.a)
  SELECT s.month, sum(s.amount)::bigint FROM (
    SELECT part.month, part.upto - coalesce(lag(part.upto) OVER (PARTITION BY part.line ORDER BY part.month), 0) AS amount FROM part) s
  GROUP BY s.month ORDER BY s.month
$$;
REVOKE ALL ON FUNCTION commercial.schedule(uuid) FROM PUBLIC;

-- Takes an amount back along the invoice's own schedule. Months already closed are never changed: their share is booked now.
CREATE FUNCTION commercial.reverse(p_invoice uuid, p_source text, p_source_id uuid, p_amount bigint) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO commercial.revenue_entry (tenant_id, invoice_id, source, source_id, month, currency, amount_minor)
  WITH plan AS (SELECT s.month, s.amount, sum(s.amount) OVER (ORDER BY s.month) AS upto, sum(s.amount) OVER () AS whole
                FROM commercial.schedule(p_invoice) s),
  part AS (SELECT month, floor((p_amount::numeric * upto * 2 + whole) / (whole * 2))
                        - floor((p_amount::numeric * (upto - amount) * 2 + whole) / (whole * 2)) AS share FROM plan WHERE whole > 0)
  SELECT i.tenant_id, i.id, p_source, p_source_id,
    greatest(part.month, date_trunc('month', now() AT TIME ZONE 'UTC')::date), i.currency, -sum(part.share)::bigint
  FROM part CROSS JOIN commercial.invoice i WHERE i.id = p_invoice AND part.share <> 0
  GROUP BY 1, 2, 5, 6
$$;
REVOKE ALL ON FUNCTION commercial.reverse(uuid, text, uuid, bigint) FROM PUBLIC;

CREATE FUNCTION commercial.recognise() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME = 'credit_note' THEN
    PERFORM commercial.reverse(NEW.invoice_id, 'credit', NEW.id, NEW.amount_minor - NEW.tax_minor);
  ELSIF OLD.state = 'draft' AND NEW.state IN ('open', 'paid') THEN
    INSERT INTO commercial.revenue_entry (tenant_id, invoice_id, source, source_id, month, currency, amount_minor)
    SELECT NEW.tenant_id, NEW.id, 'invoice', NEW.id, s.month, NEW.currency, s.amount FROM commercial.schedule(NEW.id) s WHERE s.amount <> 0;
  ELSIF OLD.state = 'open' AND NEW.state = 'void' THEN
    -- what was credited has already been taken back; only the rest is reversed
    PERFORM commercial.reverse(NEW.id, 'void', NEW.id, NEW.total_minor - NEW.tax_minor - coalesce((SELECT sum(c.amount_minor - c.tax_minor)
      FROM commercial.credit_note c WHERE c.invoice_id = NEW.id AND c.approved_by IS NOT NULL), 0)::bigint);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER recognise AFTER UPDATE ON commercial.invoice FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state)
  EXECUTE FUNCTION commercial.recognise();
CREATE TRIGGER recognise AFTER UPDATE ON commercial.credit_note FOR EACH ROW
  WHEN (OLD.approved_by IS NULL AND NEW.approved_by IS NOT NULL) EXECUTE FUNCTION commercial.recognise();

CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON commercial.revenue_entry FOR EACH ROW EXECUTE FUNCTION events.append_only();

-- ---- what a downloaded invoice says about tax and who it is from -----------------------------------------------------------
CREATE FUNCTION app.invoice_tax(p_invoice uuid) RETURNS TABLE (tax_minor bigint, tax_status text, tax_name text, tax_ppm integer,
  customer_tax_id text, seller_name text, seller_address text, seller_tax_id text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM app.require('commercial.read');
  RETURN QUERY
    SELECT i.tax_minor, i.tax_status, i.tax_name, i.tax_ppm, i.customer_tax_id, s.legal_name, s.address, s.tax_id
    FROM commercial.invoice i LEFT JOIN commercial.seller s ON true
    WHERE i.id = p_invoice AND i.tenant_id = app.current_tenant() AND i.number IS NOT NULL;
END
$$;
REVOKE ALL ON FUNCTION app.invoice_tax(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invoice_tax(uuid) TO mr_app;

-- ---- evidence --------------------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed)
VALUES ('commercial.tax_rate', 'governance', 'human_assertion', '{id}', NULL, NULL, NULL,
  '{country,rate_ppm,starts_on,requested_by,approved_by}', '{name}');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON commercial.tax_rate FOR EACH ROW EXECUTE FUNCTION ledger.capture('commercial.tax_rate');
UPDATE ledger.producer SET source = 'commercial.tax_rate'::regclass WHERE code = 'commercial.tax_rate';
UPDATE ledger.producer SET fields = fields || '{tax_treatment,changed_by}'::text[] WHERE code = 'commercial.account';
UPDATE ledger.producer SET fields = fields || '{tax_minor,tax_status,tax_ppm}'::text[] WHERE code = 'commercial.invoice';

COMMIT;
