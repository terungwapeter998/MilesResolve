-- migration: 001_continuity
-- domain: continuity
-- purpose: Phase 24. Stored conversations that may span channels, a recorded reason for every association, single-use codes
--   to continue on another channel, contact withdrawal, and human takeover that stops automated handling. Identity stays
--   with Phase 9, sending with Phase 18, cases with Phase 20.
-- compatibility: expand
-- recovery: forward-only: revoke the triggers on app.operation, app.agent_run and app.agent_step in a new migration to stop
--   enforcement; the tables hold no message content
-- tenant-impact: high
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires customer 001, execution 003, agent-runtime 004, support 001 and ledger 001. Applied as a superuser.

BEGIN;

GRANT REFERENCES ON app.customer_entity, app.inbound_receipt, app.inbound_connection TO mr_owner;

SET ROLE mr_owner;

-- A conversation holds no content and no address: only which customer it has been shown to belong to, and who has it.
CREATE TABLE app.conversation (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  customer_id    uuid,
  opened_at      timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  handling       text        NOT NULL DEFAULT 'automated' CHECK (handling IN ('automated', 'human')),
  handler        uuid,
  handling_epoch integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id),
  CHECK ((handling = 'human') = (handler IS NOT NULL))
);
CREATE INDEX conversation_customer ON app.conversation (tenant_id, customer_id, last_activity_at);
CREATE INDEX conversation_recent ON app.conversation (tenant_id, last_activity_at);

-- Why a message belongs where it does. Never rewritten; a correction is another decision.
CREATE TABLE app.continuity_decision (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  receipt_id      uuid        NOT NULL,
  outcome         text        NOT NULL CHECK (outcome IN ('CONTINUITY_CONFIRMED', 'CONTINUITY_REJECTED', 'CONTINUITY_CANDIDATE',
                    'IDENTITY_UNRESOLVED', 'CONFLICTING_EVIDENCE', 'MANUAL_REVIEW_REQUIRED', 'NEW_CONVERSATION_REQUIRED')),
  evidence        text        NOT NULL CHECK (evidence IN ('same_sender', 'verified_customer', 'handoff_code', 'chat_session',
                    'human_confirmed', 'none')),
  rule_version    text        NOT NULL CHECK (rule_version ~ '^[a-z0-9-]{1,30}$'),
  conversation_id uuid        NOT NULL,
  candidates      uuid[]      NOT NULL DEFAULT '{}' CHECK (cardinality(candidates) <= 20),
  decided_by      uuid, -- null: the platform's own rules
  at              timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.conversation (tenant_id, id)
);
CREATE INDEX continuity_decision_receipt ON app.continuity_decision (tenant_id, receipt_id, at);

-- Where each message is now: one conversation each.
CREATE TABLE app.conversation_interaction (
  tenant_id       uuid NOT NULL,
  receipt_id      uuid NOT NULL,
  conversation_id uuid NOT NULL,
  decision_id     uuid NOT NULL,
  PRIMARY KEY (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.conversation (tenant_id, id),
  FOREIGN KEY (tenant_id, decision_id) REFERENCES app.continuity_decision (tenant_id, id)
);
CREATE INDEX conversation_interaction_conversation ON app.conversation_interaction (tenant_id, conversation_id);

-- A code an agent gives a customer so that a message on another channel can be tied to this conversation.
CREATE TABLE app.channel_handoff (
  tenant_id        uuid        NOT NULL,
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  conversation_id  uuid        NOT NULL,
  to_connection_id uuid        NOT NULL,
  code_sha256      text        NOT NULL CHECK (code_sha256 ~ '^[0-9a-f]{64}$'), -- the code itself is never kept
  state            text        NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'completed', 'cancelled')),
  reason           text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  created_by       uuid        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  receipt_id       uuid, -- the message that used it
  ended_by         uuid,
  ended_at         timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, code_sha256),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.conversation (tenant_id, id),
  FOREIGN KEY (tenant_id, to_connection_id) REFERENCES app.inbound_connection (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id),
  CHECK ((state = 'completed') = (receipt_id IS NOT NULL))
);
CREATE UNIQUE INDEX channel_handoff_one_open ON app.channel_handoff (tenant_id, conversation_id, to_connection_id) WHERE state = 'ready';

-- Withdrawal and permission to be written to on a channel. Never rewritten; the latest row says what holds.
CREATE TABLE app.contact_preference (
  tenant_id   uuid        NOT NULL,
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  customer_id uuid        NOT NULL,
  channel     text        NOT NULL CHECK (channel IN ('webhook', 'email', 'webchat', 'any')),
  status      text        NOT NULL CHECK (status IN ('allowed', 'withdrawn')),
  source      text        NOT NULL CHECK (length(btrim(source)) BETWEEN 10 AND 500), -- how we know
  recorded_by uuid        NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer_entity (tenant_id, id)
);
CREATE INDEX contact_preference_customer ON app.contact_preference (tenant_id, customer_id, channel, seq);

-- Which message each customer reply answers, noted when it is asked for: cases are not visible to every caller, and the
-- check at the moment of sending must not depend on who is looking. A row here can only cause a refusal, never lift one.
CREATE TABLE app.reply_contact (
  tenant_id    uuid NOT NULL,
  operation_id uuid NOT NULL,
  receipt_id   uuid NOT NULL,
  channel      text NOT NULL CHECK (channel IN ('webhook', 'email')),
  customer_id  uuid,
  PRIMARY KEY (tenant_id, operation_id, receipt_id)
);

-- ---- web chat by invitation ----------------------------------------------------------------------------------------------
-- An agent invites one customer from a conversation. The link works once; the session it opens is short-lived. The customer
-- sees only what staff write into that session: never history, and never another channel.
CREATE TABLE app.chat_session (
  tenant_id         uuid        NOT NULL,
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  conversation_id   uuid        NOT NULL,
  connection_id     uuid        NOT NULL,
  invite_sha256     text        NOT NULL CHECK (invite_sha256 ~ '^[0-9a-f]{64}$'),
  session_sha256    text        CHECK (session_sha256 ~ '^[0-9a-f]{64}$'),
  state             text        NOT NULL DEFAULT 'invited' CHECK (state IN ('invited', 'open', 'ended')),
  reason            text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 500),
  created_by        uuid        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  invite_expires_at timestamptz NOT NULL,
  opened_at         timestamptz,
  expires_at        timestamptz,
  last_seen_at      timestamptz,
  ended_at          timestamptz,
  message_count     integer     NOT NULL DEFAULT 0 CHECK (message_count BETWEEN 0 AND 200),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES app.conversation (tenant_id, id),
  FOREIGN KEY (tenant_id, connection_id) REFERENCES app.inbound_connection (tenant_id, id)
);
-- which workspace a session belongs to, and nothing else: readable before the workspace is known
CREATE TABLE app.chat_route (
  tenant_id  uuid NOT NULL,
  session_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, session_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.chat_session (tenant_id, id)
);
CREATE INDEX chat_route_session ON app.chat_route (session_id);
CREATE TABLE app.chat_message (
  tenant_id  uuid        NOT NULL,
  receipt_id uuid        NOT NULL,
  session_id uuid        NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES app.inbound_receipt (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.chat_session (tenant_id, id)
);
CREATE INDEX chat_message_session ON app.chat_message (tenant_id, session_id, at);
CREATE TABLE app.chat_reply (
  tenant_id  uuid        NOT NULL,
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid        NOT NULL,
  author     uuid        NOT NULL,
  body       text        CHECK (length(body) BETWEEN 1 AND 4000), -- NULL only after removal
  has_body   boolean     GENERATED ALWAYS AS (body IS NOT NULL) STORED,
  sent_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  fetched_at timestamptz, -- the customer's page asked for it; not that anyone read it
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES app.chat_session (tenant_id, id)
);
CREATE INDEX chat_reply_session ON app.chat_reply (tenant_id, session_id, sent_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['conversation', 'continuity_decision', 'conversation_interaction', 'channel_handoff', 'contact_preference',
                           'reply_contact', 'chat_session', 'chat_route', 'chat_message', 'chat_reply'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
-- the worker only needs to know which workspaces have messages waiting
CREATE POLICY pending ON app.conversation_interaction FOR SELECT TO mr_maintenance USING (true);

-- the public intake: its own workspace's chat, and the route that says which workspace
CREATE POLICY ingress ON app.chat_session TO mr_ingress USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress ON app.chat_message TO mr_ingress USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress ON app.chat_reply TO mr_ingress USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY ingress_route ON app.chat_route FOR SELECT TO mr_ingress USING (true);
CREATE POLICY removal ON app.chat_reply TO mr_maintenance USING (true) WITH CHECK (true);

-- The public process may only open an invited session, keep it alive, count a message, or end it. Staff invite and end.
CREATE FUNCTION app.chat_session_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'chat: never removed' USING ERRCODE = '55000';
  END IF;
  IF current_user = 'mr_ingress' THEN
    IF TG_OP <> 'UPDATE' THEN
      RAISE EXCEPTION 'chat: a session is offered by staff' USING ERRCODE = '42501';
    END IF;
    IF OLD.state = 'invited' AND NEW.state = 'open' AND OLD.invite_expires_at > now() AND NEW.session_sha256 IS NOT NULL THEN
      NEW.opened_at := now();
      NEW.expires_at := now() + interval '8 hours';
      NEW.last_seen_at := now();
      NEW.message_count := 0;
    ELSIF OLD.state = 'open' AND NEW.state IN ('open', 'ended') AND OLD.expires_at > now()
          AND OLD.last_seen_at > now() - interval '30 minutes' AND NEW.session_sha256 = OLD.session_sha256
          AND NEW.message_count IN (OLD.message_count, OLD.message_count + 1) THEN
      NEW.last_seen_at := now();
      NEW.ended_at := CASE WHEN NEW.state = 'ended' THEN now() END;
    ELSE
      RAISE EXCEPTION 'chat: this session cannot be used' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a person invites and ends a chat' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM app.inbound_connection c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.connection_id
                     AND c.channel = 'webchat' AND c.state = 'active') THEN
      RAISE EXCEPTION 'chat: choose an active web chat connection' USING ERRCODE = '55000';
    END IF;
    IF NEW.invite_expires_at IS NULL OR NEW.invite_expires_at <= now() OR NEW.invite_expires_at > now() + interval '24 hours' THEN
      RAISE EXCEPTION 'chat: a link lasts at most 24 hours' USING ERRCODE = '55000';
    END IF;
    NEW.state := 'invited';
    NEW.created_by := app.current_principal();
    NEW.created_at := now();
    NEW.session_sha256 := NULL;
    NEW.message_count := 0;
    RETURN NEW;
  END IF;
  IF OLD.state = 'ended' OR NEW.state <> 'ended' THEN
    RAISE EXCEPTION 'chat: staff can only end a session' USING ERRCODE = '55000';
  END IF;
  NEW.ended_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.chat_session FOR EACH ROW EXECUTE FUNCTION app.chat_session_guard();

CREATE FUNCTION app.chat_session_routed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.chat_route (tenant_id, session_id) VALUES (NEW.tenant_id, NEW.id);
  RETURN NULL;
END
$$;
CREATE TRIGGER routed AFTER INSERT ON app.chat_session FOR EACH ROW EXECUTE FUNCTION app.chat_session_routed();

CREATE FUNCTION app.chat_message_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'chat: a message stays where it was sent' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.chat_session s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.session_id AND s.state = 'open') THEN
    RAISE EXCEPTION 'chat: this session cannot be used' USING ERRCODE = '55000';
  END IF;
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.chat_message FOR EACH ROW EXECUTE FUNCTION app.chat_message_guard();

CREATE FUNCTION app.chat_reply_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  s record;
  c record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'chat: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN -- the grants leave two changes: marking it fetched, and removing the words
    IF current_user = 'mr_maintenance' AND NEW.body IS NOT NULL THEN
      RAISE EXCEPTION 'chat: words can only be removed' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a person writes to a customer' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  SELECT x.conversation_id, x.state, x.expires_at INTO s FROM app.chat_session x
    WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.session_id;
  IF s.state IS DISTINCT FROM 'open' OR s.expires_at <= now() THEN
    RAISE EXCEPTION 'chat: the customer has not opened it, or it has ended' USING ERRCODE = '55000';
  END IF;
  SELECT x.handling, x.handler, x.customer_id INTO c FROM app.conversation x
    WHERE x.tenant_id = NEW.tenant_id AND x.id = s.conversation_id FOR SHARE;
  IF c.handling = 'human' AND c.handler <> app.current_principal() THEN
    RAISE EXCEPTION 'takeover: somebody else is handling this conversation' USING ERRCODE = '55000';
  END IF;
  IF app.contact_withdrawn(c.customer_id, 'webchat') THEN
    RAISE EXCEPTION 'contact: this customer has withdrawn permission to be written to on this channel' USING ERRCODE = '55000';
  END IF;
  NEW.author := app.current_principal();
  NEW.sent_at := clock_timestamp();
  NEW.fetched_at := NULL;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.chat_reply FOR EACH ROW EXECUTE FUNCTION app.chat_reply_guard();

-- metrics across workspaces: states and times only
CREATE POLICY figures ON app.conversation FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY figures ON app.continuity_decision FOR SELECT TO mr_maintenance USING (true);

CREATE FUNCTION app.contact_withdrawn(p_customer uuid, p_channel text) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT DISTINCT ON (p.channel) p.channel, p.status FROM app.contact_preference p
                   WHERE p.customer_id = p_customer AND p.channel IN (p_channel, 'any') ORDER BY p.channel, p.seq DESC) latest
    WHERE latest.status = 'withdrawn') -- either withdrawal holds: permission for one channel does not lift a general one
$$;

-- ---- guards ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.conversation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'conversation: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.handling := 'automated';
    NEW.handler := NULL;
    NEW.handling_epoch := 0;
    NEW.opened_at := now();
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.id <> OLD.id OR NEW.opened_at <> OLD.opened_at THEN
    RAISE EXCEPTION 'conversation: immutable column' USING ERRCODE = '55000';
  END IF;
  -- once shown to belong to someone, it never becomes someone else's; a merge of records is Phase 9's to express
  IF OLD.customer_id IS NOT NULL AND NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'conversation: it already belongs to a customer' USING ERRCODE = '55000';
  END IF;
  IF (NEW.handling, NEW.handler) IS DISTINCT FROM (OLD.handling, OLD.handler) THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a person takes or releases a conversation' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('support.work');
    -- taking from, or releasing for, somebody else is a supervisor's act
    IF OLD.handling = 'human' AND OLD.handler <> who THEN
      PERFORM app.require('support.manage');
    END IF;
    IF NEW.handling = 'human' AND NEW.handler <> who THEN
      RAISE EXCEPTION 'conversation: you take it yourself' USING ERRCODE = '42501';
    END IF;
    NEW.handling_epoch := OLD.handling_epoch + 1;
  ELSE
    NEW.handling_epoch := OLD.handling_epoch;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.conversation FOR EACH ROW EXECUTE FUNCTION app.conversation_guard();

-- The rules live in the application; what may never happen lives here.
CREATE FUNCTION app.continuity_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  r     record;
  c     app.conversation;
  mine  uuid;
  used  boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'continuity: decisions are never rewritten' USING ERRCODE = '55000';
  END IF;
  NEW.decided_by := app.current_principal();
  NEW.at := clock_timestamp();
  IF NEW.decided_by IS NOT NULL THEN
    PERFORM app.require('support.work');
  END IF;
  -- named columns: the application's login may not read the content column
  SELECT x.status, x.connection_id INTO r FROM app.inbound_receipt x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.receipt_id;
  IF r.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'continuity: no such accepted message' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO c FROM app.conversation x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.conversation_id FOR UPDATE;
  SELECT l.customer_id INTO mine FROM app.interaction_customer l WHERE l.tenant_id = NEW.tenant_id AND l.receipt_id = NEW.receipt_id;
  IF mine IS NOT NULL AND c.customer_id IS NOT NULL AND mine <> c.customer_id THEN
    RAISE EXCEPTION 'continuity: the message and the conversation belong to different customers' USING ERRCODE = '55000';
  END IF;
  SELECT EXISTS (SELECT 1 FROM app.conversation_interaction i WHERE i.tenant_id = NEW.tenant_id AND i.conversation_id = NEW.conversation_id
                   AND i.receipt_id <> NEW.receipt_id) INTO used;
  IF NOT used THEN
    RETURN NEW; -- a conversation of its own needs no evidence
  END IF;

  IF NEW.outcome <> 'CONTINUITY_CONFIRMED' THEN
    RAISE EXCEPTION 'continuity: only a confirmed decision joins an existing conversation' USING ERRCODE = '55000';
  END IF;
  IF NEW.evidence = 'same_sender' AND EXISTS (
       SELECT 1 FROM app.conversation_interaction i
       JOIN app.inbound_receipt o ON o.tenant_id = i.tenant_id AND o.id = i.receipt_id
       JOIN app.interaction_sender a ON a.tenant_id = o.tenant_id AND a.receipt_id = o.id
       JOIN app.interaction_sender b ON b.tenant_id = o.tenant_id AND b.receipt_id = NEW.receipt_id
       WHERE i.tenant_id = NEW.tenant_id AND i.conversation_id = NEW.conversation_id AND o.connection_id = r.connection_id
         AND coalesce('x:' || a.external_id, 'e:' || lower(a.email), 'p:' || a.phone)
           = coalesce('x:' || b.external_id, 'e:' || lower(b.email), 'p:' || b.phone)) THEN
    RETURN NEW;
  END IF;
  -- across channels: the sender's address is a verified one of the very customer the conversation belongs to
  IF NEW.evidence = 'verified_customer' AND mine = c.customer_id AND EXISTS (
       SELECT 1 FROM app.interaction_sender s
       JOIN app.customer_identifier k ON k.tenant_id = s.tenant_id AND k.state = 'verified'
        AND ((k.kind = 'email' AND k.value = lower(s.email)) OR (k.kind = 'phone' AND k.value = s.phone))
       WHERE s.tenant_id = NEW.tenant_id AND s.receipt_id = NEW.receipt_id AND k.customer_id = c.customer_id)
     -- a caller or sender number is easily forged: it never joins channels by itself
     AND NOT EXISTS (SELECT 1 FROM app.inbound_connection n WHERE n.tenant_id = NEW.tenant_id AND n.id = r.connection_id
                       AND n.channel IN ('sms', 'voice')) THEN
    RETURN NEW;
  END IF;
  IF NEW.evidence = 'handoff_code' AND EXISTS (
       SELECT 1 FROM app.channel_handoff h WHERE h.tenant_id = NEW.tenant_id AND h.conversation_id = NEW.conversation_id
         AND h.receipt_id = NEW.receipt_id AND h.state = 'completed') THEN
    RETURN NEW;
  END IF;
  IF NEW.evidence = 'chat_session' AND EXISTS (
       SELECT 1 FROM app.chat_message m JOIN app.chat_session s ON s.tenant_id = m.tenant_id AND s.id = m.session_id
       WHERE m.tenant_id = NEW.tenant_id AND m.receipt_id = NEW.receipt_id AND s.conversation_id = NEW.conversation_id) THEN
    RETURN NEW;
  END IF;
  IF NEW.evidence = 'human_confirmed' AND NEW.decided_by IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'continuity: the evidence named does not hold' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.continuity_decision
  FOR EACH ROW EXECUTE FUNCTION app.continuity_decision_guard();

CREATE FUNCTION app.conversation_interaction_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  d app.continuity_decision;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'conversation: a message is moved, never dropped' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tenant_id <> OLD.tenant_id OR NEW.receipt_id <> OLD.receipt_id OR app.current_principal() IS NULL THEN
      RAISE EXCEPTION 'conversation: only a person moves a message' USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT * INTO d FROM app.continuity_decision x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.decision_id;
  IF d.receipt_id IS DISTINCT FROM NEW.receipt_id OR d.conversation_id IS DISTINCT FROM NEW.conversation_id THEN
    RAISE EXCEPTION 'conversation: the decision is about something else' USING ERRCODE = '55000';
  END IF;
  UPDATE app.conversation c SET
      customer_id = coalesce(c.customer_id,
        (SELECT l.customer_id FROM app.interaction_customer l WHERE l.tenant_id = NEW.tenant_id AND l.receipt_id = NEW.receipt_id)),
      last_activity_at = greatest(c.last_activity_at,
        (SELECT r.received_at FROM app.inbound_receipt r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.receipt_id))
    WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.conversation_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.conversation_interaction
  FOR EACH ROW EXECUTE FUNCTION app.conversation_interaction_guard();

CREATE FUNCTION app.channel_handoff_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  who uuid := app.current_principal();
  r   record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'handoff: never removed' USING ERRCODE = '55000';
  END IF;
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a person offers and accepts a handoff' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM app.inbound_connection x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.to_connection_id AND x.state = 'active') THEN
      RAISE EXCEPTION 'handoff: that channel is not available' USING ERRCODE = '55000';
    END IF;
    IF NEW.expires_at IS NULL OR NEW.expires_at <= now() OR NEW.expires_at > now() + interval '72 hours' THEN
      RAISE EXCEPTION 'handoff: a code lasts at most 72 hours' USING ERRCODE = '55000';
    END IF;
    NEW.state := 'ready';
    NEW.created_by := who;
    NEW.created_at := now();
    NEW.receipt_id := NULL;
    NEW.ended_by := NULL;
    NEW.ended_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.state <> 'ready' OR NEW.state = 'ready'
     OR (to_jsonb(NEW) - 'state' - 'receipt_id' - 'ended_by' - 'ended_at') <> (to_jsonb(OLD) - 'state' - 'receipt_id' - 'ended_by' - 'ended_at') THEN
    RAISE EXCEPTION 'handoff: a code is used or cancelled once' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'completed' THEN
    SELECT x.status, x.connection_id, x.received_at INTO r FROM app.inbound_receipt x
      WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.receipt_id;
    IF OLD.expires_at <= now() THEN
      RAISE EXCEPTION 'handoff: the code has expired' USING ERRCODE = '55000';
    END IF;
    IF r.status IS DISTINCT FROM 'accepted' OR r.connection_id <> OLD.to_connection_id OR r.received_at < OLD.created_at THEN
      RAISE EXCEPTION 'handoff: that message did not arrive on the offered channel after the offer' USING ERRCODE = '55000';
    END IF;
  ELSE
    NEW.receipt_id := NULL;
  END IF;
  NEW.ended_by := who;
  NEW.ended_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.channel_handoff FOR EACH ROW EXECUTE FUNCTION app.channel_handoff_guard();

CREATE FUNCTION app.contact_preference_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'preference: never rewritten' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a preference is recorded by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('support.work');
  NEW.recorded_by := app.current_principal();
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.contact_preference
  FOR EACH ROW EXECUTE FUNCTION app.contact_preference_guard();

-- ---- events: identifiers only ---------------------------------------------------------------------------------------------
INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('interaction.received', 2, 'BC-03', 'interaction', 'confidential', 'mr_ingress'), -- adds the webchat channel
  ('conversation.message_associated', 1, 'continuity', 'domain', 'internal', 'mr_app'),
  ('conversation.handoff_completed',  1, 'continuity', 'domain', 'internal', 'mr_app'),
  ('conversation.handling_changed',   1, 'continuity', 'domain', 'internal', 'mr_app');

CREATE FUNCTION app.continuity_published() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME = 'continuity_decision' THEN
    INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
    VALUES (NEW.tenant_id, 'conversation.message_associated', 1, 'conversation', NEW.conversation_id, NEW.id, now(),
      jsonb_build_object('conversationId', NEW.conversation_id, 'receiptId', NEW.receipt_id, 'outcome', NEW.outcome,
                         'evidence', NEW.evidence, 'ruleVersion', NEW.rule_version));
  ELSIF TG_TABLE_NAME = 'channel_handoff' THEN
    IF NEW.state = 'completed' THEN
      INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
      VALUES (NEW.tenant_id, 'conversation.handoff_completed', 1, 'conversation', NEW.conversation_id, NEW.id, now(),
        jsonb_build_object('conversationId', NEW.conversation_id, 'handoffId', NEW.id, 'receiptId', NEW.receipt_id));
    END IF;
  ELSIF NEW.handling_epoch <> OLD.handling_epoch THEN
    INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
    VALUES (NEW.tenant_id, 'conversation.handling_changed', 1, 'conversation', NEW.id, gen_random_uuid(), now(),
      jsonb_build_object('conversationId', NEW.id, 'handling', NEW.handling, 'epoch', NEW.handling_epoch));
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER published AFTER INSERT ON app.continuity_decision FOR EACH ROW EXECUTE FUNCTION app.continuity_published();
CREATE TRIGGER published AFTER UPDATE ON app.channel_handoff FOR EACH ROW EXECUTE FUNCTION app.continuity_published();
CREATE TRIGGER published AFTER UPDATE ON app.conversation FOR EACH ROW EXECUTE FUNCTION app.continuity_published();

GRANT SELECT, INSERT (tenant_id, customer_id, last_activity_at), UPDATE (customer_id, last_activity_at, handling, handler)
  ON app.conversation TO mr_app;
GRANT SELECT, INSERT (tenant_id, receipt_id, outcome, evidence, rule_version, conversation_id, candidates) ON app.continuity_decision TO mr_app;
GRANT SELECT, INSERT, UPDATE (conversation_id, decision_id) ON app.conversation_interaction TO mr_app;
GRANT SELECT, INSERT (tenant_id, conversation_id, to_connection_id, code_sha256, reason, created_by, expires_at),
  UPDATE (state, receipt_id) ON app.channel_handoff TO mr_app;
GRANT SELECT, INSERT (tenant_id, customer_id, channel, status, source, recorded_by) ON app.contact_preference TO mr_app;
GRANT SELECT, INSERT ON app.reply_contact TO mr_app;
GRANT SELECT (tenant_id, id, conversation_id, connection_id, state, reason, created_by, created_at, invite_expires_at, opened_at,
    expires_at, last_seen_at, ended_at, message_count),
  INSERT (tenant_id, conversation_id, connection_id, invite_sha256, reason, invite_expires_at), UPDATE (state) ON app.chat_session TO mr_app;
GRANT SELECT (tenant_id, id, conversation_id, connection_id, invite_sha256, session_sha256, state, invite_expires_at, expires_at,
    last_seen_at, message_count),
  UPDATE (state, session_sha256, last_seen_at, message_count) ON app.chat_session TO mr_ingress;
GRANT INSERT (tenant_id, session_id) ON app.chat_route TO mr_app;
GRANT SELECT ON app.chat_route TO mr_ingress;
GRANT SELECT ON app.chat_message TO mr_app, mr_ingress;
GRANT INSERT (tenant_id, receipt_id, session_id) ON app.chat_message TO mr_ingress;
GRANT SELECT, INSERT (tenant_id, session_id, author, body) ON app.chat_reply TO mr_app;
GRANT SELECT (tenant_id, id, session_id, body, sent_at, fetched_at), UPDATE (fetched_at) ON app.chat_reply TO mr_ingress;
GRANT SELECT (tenant_id, sent_at, has_body), UPDATE (body) ON app.chat_reply TO mr_maintenance;
GRANT SELECT (tenant_id, receipt_id) ON app.conversation_interaction TO mr_maintenance;
GRANT SELECT (handling) ON app.conversation TO mr_maintenance;
GRANT SELECT (outcome, at) ON app.continuity_decision TO mr_maintenance;

-- ---- enforcement on what others own: functions here, attached below ----------------------------------------------------
CREATE FUNCTION app.human_has_conversation(p_receipt uuid) RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  -- a chat message counts from the moment it arrives, before it has been placed
  SELECT c.handler FROM app.conversation c
  WHERE c.handling = 'human' AND c.id IN (
    SELECT i.conversation_id FROM app.conversation_interaction i WHERE i.receipt_id = p_receipt
    UNION SELECT s.conversation_id FROM app.chat_message m JOIN app.chat_session s ON s.tenant_id = m.tenant_id AND s.id = m.session_id
          WHERE m.receipt_id = p_receipt)
  LIMIT 1
$$;

-- After a person takes over, no agent starts a run or takes another step on that conversation.
CREATE FUNCTION app.agent_yields_to_human() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  receipt uuid;
BEGIN
  IF TG_TABLE_NAME = 'agent_run' THEN
    receipt := NEW.receipt_id;
  ELSE
    SELECT a.receipt_id INTO receipt FROM app.agent_run a WHERE a.tenant_id = NEW.tenant_id AND a.task_id = NEW.task_id;
  END IF;
  IF app.human_has_conversation(receipt) IS NOT NULL THEN
    RAISE EXCEPTION 'takeover: a person is handling this conversation' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

-- The message a customer reply answers, found through its case: provider ids are unique per connection only.
CREATE FUNCTION app.reply_target(p_tenant uuid, p_payload jsonb) RETURNS TABLE (receipt_id uuid, channel text, customer_id uuid)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT r.id, n.channel, coalesce(l.customer_id, k.customer_id)
  FROM app.support_case k
  JOIN app.case_interaction i ON i.tenant_id = k.tenant_id AND i.case_id = k.id
  JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
  JOIN app.inbound_connection n ON n.tenant_id = r.tenant_id AND n.id = r.connection_id
  LEFT JOIN app.interaction_customer l ON l.tenant_id = r.tenant_id AND l.receipt_id = r.id
  WHERE k.tenant_id = p_tenant AND k.reference = p_payload ->> 'caseReference' AND r.provider_message_id = p_payload ->> 'inReplyTo'
$$;

CREATE FUNCTION app.reply_respects_contact() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  t       record;
  handler uuid;
  matched boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    FOR t IN SELECT * FROM app.reply_target(NEW.tenant_id, NEW.payload) LOOP
      matched := true;
      IF t.channel = 'webchat' THEN
        RAISE EXCEPTION 'contact: a chat is answered in the chat, not by a sent reply' USING ERRCODE = '55000';
      END IF;
      IF app.contact_withdrawn(t.customer_id, t.channel) THEN
        RAISE EXCEPTION 'contact: this customer has withdrawn permission to be written to on this channel' USING ERRCODE = '55000';
      END IF;
      handler := app.human_has_conversation(t.receipt_id);
      IF handler IS NOT NULL AND handler IS DISTINCT FROM NEW.requested_by THEN
        RAISE EXCEPTION 'takeover: somebody else is handling this conversation' USING ERRCODE = '55000';
      END IF;
      INSERT INTO app.reply_contact (tenant_id, operation_id, receipt_id, channel, customer_id)
      VALUES (NEW.tenant_id, NEW.id, t.receipt_id, t.channel, t.customer_id);
    END LOOP;
    -- nothing to check against is not the same as nothing withdrawn
    IF NOT matched THEN
      RAISE EXCEPTION 'contact: the message being answered could not be found' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  -- checked again at the moment of sending: a withdrawal after the request still stops it
  -- a reply with no recorded target (asked for before this migration) cannot be checked, so it is not sent
  IF NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying')
     AND (NOT EXISTS (SELECT 1 FROM app.reply_contact x WHERE x.tenant_id = OLD.tenant_id AND x.operation_id = OLD.id)
       OR EXISTS (SELECT 1 FROM app.reply_contact x
                  LEFT JOIN app.interaction_customer l ON l.tenant_id = x.tenant_id AND l.receipt_id = x.receipt_id
                  WHERE x.tenant_id = OLD.tenant_id AND x.operation_id = OLD.id -- the customer may have been identified since
                    AND app.contact_withdrawn(coalesce(l.customer_id, x.customer_id), x.channel))) THEN
    NEW.state := CASE WHEN OLD.attempts = 0 THEN 'denied' ELSE 'unknown' END;
    NEW.outcome_code := CASE WHEN OLD.attempts = 0 THEN NULL ELSE 'retry_refused' END;
    NEW.refusals := NEW.refusals || CASE WHEN EXISTS (SELECT 1 FROM app.reply_contact x WHERE x.tenant_id = OLD.tenant_id
      AND x.operation_id = OLD.id) THEN 'contact_withdrawn' ELSE 'contact_unverifiable' END;
    NEW.attempts := OLD.attempts;
    NEW.claimed_at := OLD.claimed_at;
    NEW.started_at := OLD.started_at;
    NEW.finished_at := now();
  END IF;
  RETURN NEW;
END
$$;

RESET ROLE;

-- a third kind of connection: messages typed into an invited chat
ALTER TABLE app.inbound_connection DROP CONSTRAINT inbound_connection_channel_check;
ALTER TABLE app.inbound_connection ADD CONSTRAINT inbound_connection_channel_check CHECK (channel IN ('webhook', 'email', 'webchat')) NOT VALID;
ALTER TABLE app.inbound_connection VALIDATE CONSTRAINT inbound_connection_channel_check;

-- the worker must tell waiting messages from quarantined ones, which are never placed
GRANT SELECT (status) ON app.inbound_receipt TO mr_maintenance;

CREATE TRIGGER y_yield BEFORE INSERT ON app.agent_run FOR EACH ROW EXECUTE FUNCTION app.agent_yields_to_human();
CREATE TRIGGER y_yield BEFORE INSERT ON app.agent_step FOR EACH ROW EXECUTE FUNCTION app.agent_yields_to_human();
CREATE TRIGGER y_contact BEFORE INSERT ON app.operation FOR EACH ROW
  WHEN (NEW.operation = 'support.message_send') EXECUTE FUNCTION app.reply_respects_contact();
CREATE TRIGGER y_contact_send BEFORE UPDATE ON app.operation FOR EACH ROW
  WHEN (OLD.operation = 'support.message_send') EXECUTE FUNCTION app.reply_respects_contact();

-- ---- evidence -------------------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('continuity.decision', 'governance', 'system_record', '{id}', NULL, NULL, 'at',
    '{receipt_id,conversation_id,outcome,evidence,rule_version,decided_by}', '{}');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.continuity_decision FOR EACH ROW EXECUTE FUNCTION ledger.capture('continuity.decision');
UPDATE ledger.producer SET source = 'app.continuity_decision'::regclass WHERE code = 'continuity.decision';

COMMIT;
