-- migration: 002_channels
-- domain: continuity
-- purpose: Phase 24. SMS, voice and social connections; delivery and read reports from the receiving gateway; a second reply
--   held until the first has definitely failed; files sent in a web chat, quarantined until scanned.
-- compatibility: expand
-- recovery: forward-only: a held reply is released by deleting its reply_fallback row as the owner; drop the tables otherwise
-- tenant-impact: high
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires continuity 001. Applied as a superuser.

BEGIN;

ALTER TABLE app.inbound_connection DROP CONSTRAINT inbound_connection_channel_check;
ALTER TABLE app.inbound_connection ADD CONSTRAINT inbound_connection_channel_check
  CHECK (channel IN ('webhook', 'email', 'webchat', 'sms', 'voice', 'social')) NOT VALID;
ALTER TABLE app.inbound_connection VALIDATE CONSTRAINT inbound_connection_channel_check;

SET ROLE mr_owner;

ALTER TABLE app.contact_preference DROP CONSTRAINT contact_preference_channel_check;
ALTER TABLE app.contact_preference ADD CONSTRAINT contact_preference_channel_check
  CHECK (channel IN ('webhook', 'email', 'webchat', 'sms', 'voice', 'social', 'any'));
ALTER TABLE app.reply_contact DROP CONSTRAINT reply_contact_channel_check;
ALTER TABLE app.reply_contact ADD CONSTRAINT reply_contact_channel_check CHECK (channel IN ('webhook', 'email', 'sms', 'voice', 'social'));

-- What the receiving gateway says became of a reply. A claim signed with one connection's secret; it counts only for a reply
-- that answers a message of that same connection, which is decided when it is read.
CREATE TABLE app.delivery_receipt (
  tenant_id     uuid        NOT NULL,
  operation_id  uuid        NOT NULL,
  connection_id uuid        NOT NULL,
  status        text        NOT NULL CHECK (status IN ('delivered', 'read', 'failed')),
  received_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation_id, connection_id, status),
  FOREIGN KEY (tenant_id, connection_id) REFERENCES app.inbound_connection (tenant_id, id)
);
CREATE INDEX delivery_receipt_connection ON app.delivery_receipt (tenant_id, connection_id, received_at);

-- "Send this one only if that one fails." Both are ordinary replies, asked for by a person and approved as usual.
CREATE TABLE app.reply_fallback (
  tenant_id    uuid        NOT NULL,
  operation_id uuid        NOT NULL,
  primary_id   uuid        NOT NULL CHECK (primary_id <> operation_id),
  created_by   uuid        NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation_id)
);

CREATE TABLE app.chat_attachment (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  session_id   uuid        NOT NULL,
  filename     text        NOT NULL CHECK (filename ~ '^[A-Za-z0-9 ._-]{1,100}$'),
  content_type text        NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'application/pdf', 'text/plain')),
  body         bytea       CHECK (octet_length(body) BETWEEN 1 AND 1048576), -- NULL only after removal
  has_body     boolean     GENERATED ALWAYS AS (body IS NOT NULL) STORED,
  scan         text        NOT NULL DEFAULT 'pending' CHECK (scan IN ('pending', 'clean', 'rejected')),
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.chat_session (tenant_id, id)
);
CREATE INDEX chat_attachment_session ON app.chat_attachment (tenant_id, session_id);
CREATE INDEX chat_attachment_pending ON app.chat_attachment (tenant_id, at) WHERE scan = 'pending';

-- who opened a customer's file, as app.content_access does for messages
CREATE TABLE app.attachment_access (
  tenant_id     uuid        NOT NULL,
  attachment_id uuid        NOT NULL,
  principal_id  uuid        NOT NULL DEFAULT app.current_principal(),
  at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, attachment_id, principal_id, at),
  FOREIGN KEY (tenant_id, attachment_id) REFERENCES app.chat_attachment (tenant_id, id)
);
ALTER TABLE app.attachment_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.attachment_access FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.attachment_access TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON app.attachment_access FOR EACH ROW EXECUTE FUNCTION events.append_only();
GRANT SELECT, INSERT (tenant_id, attachment_id) ON app.attachment_access TO mr_app;

-- the customer's page says a reply was on screen while the page was visible; not that it was understood
ALTER TABLE app.chat_reply ADD COLUMN seen_at timestamptz;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_receipt', 'reply_fallback', 'chat_attachment'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
CREATE POLICY ingress ON app.delivery_receipt TO mr_ingress USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress ON app.chat_attachment TO mr_ingress USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY removal ON app.chat_attachment TO mr_maintenance USING (true) WITH CHECK (true);

CREATE FUNCTION app.delivery_receipt_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'delivery: a report is never rewritten' USING ERRCODE = '55000';
  END IF;
  NEW.received_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.delivery_receipt FOR EACH ROW EXECUTE FUNCTION app.delivery_receipt_guard();

-- the reports that may be believed for a reply: those of the connection whose message it answers
CREATE FUNCTION app.reply_reports(p_operation uuid) RETURNS text[] LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(array_agg(d.status), '{}') FROM app.reply_contact x
  JOIN app.inbound_receipt r ON r.tenant_id = x.tenant_id AND r.id = x.receipt_id
  JOIN app.delivery_receipt d ON d.tenant_id = x.tenant_id AND d.operation_id = x.operation_id AND d.connection_id = r.connection_id
  WHERE x.operation_id = p_operation
$$;

-- Held while the first reply has not definitely failed. An unknown outcome is not failure: it may have arrived.
CREATE FUNCTION app.fallback_held(p_tenant uuid, p_operation uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM app.reply_fallback f JOIN app.operation p ON p.tenant_id = f.tenant_id AND p.id = f.primary_id
    WHERE f.tenant_id = p_tenant AND f.operation_id = p_operation
      AND NOT ((p.state = 'failed' OR 'failed' = ANY (app.reply_reports(p.id)))
               AND NOT app.reply_reports(p.id) && ARRAY['delivered', 'read']))
$$;

CREATE FUNCTION app.reply_fallback_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  first record;
  second record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'fallback: not changed; cancel the reply instead' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a person arranges a fallback' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  SELECT o.operation, o.state, o.payload ->> 'caseReference' AS ref INTO first
    FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.primary_id;
  SELECT o.operation, o.state, o.payload ->> 'caseReference' AS ref INTO second
    FROM app.operation o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.operation_id FOR UPDATE;
  IF first.operation IS DISTINCT FROM 'support.message_send' OR second.operation IS DISTINCT FROM 'support.message_send'
     OR first.ref IS DISTINCT FROM second.ref THEN
    RAISE EXCEPTION 'fallback: both must be replies of the same case' USING ERRCODE = '55000';
  END IF;
  -- before approval, so that it cannot already be on its way
  IF second.state <> 'awaiting_approval' OR first.state NOT IN ('awaiting_approval', 'approved', 'executing', 'retrying', 'accepted') THEN
    RAISE EXCEPTION 'fallback: arrange it before the second reply is approved, while the first is still open' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM app.reply_contact a JOIN app.reply_contact b ON b.tenant_id = a.tenant_id AND b.operation_id = NEW.operation_id
             WHERE a.tenant_id = NEW.tenant_id AND a.operation_id = NEW.primary_id AND a.channel = b.channel) THEN
    RAISE EXCEPTION 'fallback: choose another channel' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM app.reply_fallback f WHERE f.tenant_id = NEW.tenant_id
             AND (f.operation_id = NEW.primary_id OR f.primary_id = NEW.operation_id)) THEN
    RAISE EXCEPTION 'fallback: one step only, no chains' USING ERRCODE = '55000';
  END IF;
  NEW.created_by := app.current_principal();
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.reply_fallback FOR EACH ROW EXECUTE FUNCTION app.reply_fallback_guard();

CREATE FUNCTION app.chat_attachment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'attachment: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- the session row lock of the upload makes this count exact
    IF NOT EXISTS (SELECT 1 FROM app.chat_session s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.session_id AND s.state = 'open')
       OR (SELECT count(*) FROM app.chat_attachment a WHERE a.tenant_id = NEW.tenant_id AND a.session_id = NEW.session_id) >= 5 THEN
      RAISE EXCEPTION 'attachment: no more files can be added' USING ERRCODE = '55000';
    END IF;
    NEW.scan := 'pending';
    NEW.at := now();
    RETURN NEW;
  END IF;
  IF current_user = 'mr_maintenance' THEN
    IF NEW.body IS NOT NULL THEN
      RAISE EXCEPTION 'attachment: a file can only be removed' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  -- only the scanner, which is nobody, gives a verdict, and only once
  IF app.current_principal() IS NOT NULL OR OLD.scan <> 'pending' THEN
    RAISE EXCEPTION 'authorization denied: a verdict comes from the scanner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.chat_attachment FOR EACH ROW EXECUTE FUNCTION app.chat_attachment_guard();

GRANT SELECT ON app.delivery_receipt TO mr_app, mr_ingress;
GRANT INSERT (tenant_id, operation_id, connection_id, status) ON app.delivery_receipt TO mr_ingress;
GRANT SELECT, INSERT (tenant_id, operation_id, primary_id, created_by) ON app.reply_fallback TO mr_app;
GRANT SELECT, UPDATE (scan) ON app.chat_attachment TO mr_app;
GRANT SELECT (tenant_id, id, session_id), INSERT (tenant_id, session_id, filename, content_type, body) ON app.chat_attachment TO mr_ingress;
GRANT SELECT (tenant_id, at, has_body, scan), UPDATE (body) ON app.chat_attachment TO mr_maintenance;
GRANT SELECT (seen_at), UPDATE (seen_at) ON app.chat_reply TO mr_ingress;

RESET ROLE;
COMMIT;
