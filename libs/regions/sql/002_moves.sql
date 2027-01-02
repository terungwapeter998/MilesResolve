-- migration: 002_moves
-- domain: regions
-- purpose: Phase 29. The record of a workspace moving between regional databases, sandbox (test) workspaces, and refusal
--   to serve a workspace that is frozen, arriving, moved away or an expired sandbox.
-- compatibility: expand
-- recovery: forward-only: restore the function bodies of regions 001
-- tenant-impact: high
-- security-review: not yet reviewed. Replaces the body of the function every row-security policy depends on.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires regions 001. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE platform.tenant_move (
  id           uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id    uuid        NOT NULL, -- no foreign key: at the destination the record arrives with the workspace
  from_region  text        NOT NULL,
  to_region    text        NOT NULL,
  -- requested, frozen, then at the source moved or aborted; at the destination incoming, then completed
  state        text        NOT NULL DEFAULT 'requested' CHECK (state IN
    ('requested', 'frozen', 'incoming', 'moved', 'completed', 'aborted')),
  reason       text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 20 AND 500),
  requested_by uuid        NOT NULL,
  approved_by  uuid,
  verified     jsonb,       -- per table: rows and digest that matched at both ends
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (from_region <> to_region)
);
CREATE UNIQUE INDEX tenant_move_open ON platform.tenant_move (tenant_id) WHERE state IN ('requested', 'frozen', 'incoming');

CREATE TABLE platform.sandbox (
  tenant_id  uuid        NOT NULL PRIMARY KEY REFERENCES platform.tenant (id),
  parent_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  created_by uuid        NOT NULL,
  expires_at timestamptz NOT NULL,
  closed_at  timestamptz
);

RESET ROLE;

REVOKE ALL ON platform.tenant_move, platform.sandbox FROM PUBLIC;
GRANT SELECT, INSERT ON platform.tenant_move TO mr_platform;
GRANT UPDATE (state, approved_by) ON platform.tenant_move TO mr_platform;
GRANT SELECT ON platform.tenant_move, platform.sandbox TO mr_verifier;

-- Operators ask, a second one approves (which freezes the workspace), and only a frozen move can be aborted. The other
-- states are set by tools/db/tenant_move.py, which is a superuser and runs with triggers off.
CREATE FUNCTION platform.tenant_move_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'move: never removed' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.requested_by);
    NEW.state := 'requested'; NEW.approved_by := NULL; NEW.verified := NULL;
    IF NEW.from_region IS DISTINCT FROM (SELECT d.region FROM platform.deployment_region d) THEN
      RAISE EXCEPTION 'move: ask at the database that holds the workspace' USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM platform.region r WHERE r.id = NEW.to_region AND r.state = 'active') THEN
      RAISE EXCEPTION 'move: the destination region is not active' USING ERRCODE = '55000';
    END IF;
    IF EXISTS (SELECT 1 FROM platform.sandbox s WHERE s.tenant_id = NEW.tenant_id)
       OR EXISTS (SELECT 1 FROM platform.sandbox s WHERE s.parent_id = NEW.tenant_id AND s.closed_at IS NULL) THEN
      RAISE EXCEPTION 'move: close sandboxes first; a sandbox itself is not moved' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.state = 'requested' AND NEW.state = 'frozen' THEN
    PERFORM events.authenticate_operator(NEW.approved_by);
    IF NEW.approved_by = OLD.requested_by THEN
      RAISE EXCEPTION 'move: approved by someone other than who asked' USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.state IN ('requested', 'frozen') AND NEW.state = 'aborted' THEN
    PERFORM events.authenticate_operator(NEW.approved_by);
  ELSE
    RAISE EXCEPTION 'move: not allowed from % to %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.tenant_move
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_move_guard();

-- a sandbox follows its parent's residency
CREATE OR REPLACE FUNCTION platform.profile_of(p_tenant uuid) RETURNS platform.residency_profile
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p.* FROM platform.tenant_region a
  JOIN platform.residency_profile p ON p.key = a.profile_key AND p.version = a.profile_version
  WHERE a.tenant_id = coalesce((SELECT s.parent_id FROM platform.sandbox s WHERE s.tenant_id = p_tenant), p_tenant)
    AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app_verify.verify_active_tenant(token text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  tenant uuid;
  current_state text;
BEGIN
  tenant := app_verify.verify_tenant(token);
  SELECT t.state INTO current_state FROM platform.tenant t WHERE t.id = tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant rejected: unknown' USING ERRCODE = '28000';
  END IF;
  IF current_state <> 'active' THEN
    RAISE EXCEPTION 'tenant rejected: not-active' USING ERRCODE = '28000';
  END IF;
  IF EXISTS (SELECT 1 FROM platform.tenant_move m WHERE m.tenant_id = tenant AND m.state IN ('frozen', 'incoming', 'moved')) THEN
    RAISE EXCEPTION 'tenant rejected: moving' USING ERRCODE = '28000';
  END IF;
  IF EXISTS (SELECT 1 FROM platform.sandbox s WHERE s.tenant_id = tenant AND (s.expires_at <= now() OR s.closed_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'tenant rejected: sandbox-ended' USING ERRCODE = '28000';
  END IF;
  -- a sandbox lives only as long as its parent may
  IF EXISTS (SELECT 1 FROM platform.sandbox s JOIN platform.tenant p ON p.id = s.parent_id
             WHERE s.tenant_id = tenant AND p.state <> 'active') THEN
    RAISE EXCEPTION 'tenant rejected: not-active' USING ERRCODE = '28000';
  END IF;
  IF EXISTS (SELECT 1 FROM platform.tenant_region a JOIN platform.region r ON r.id = a.region
             WHERE a.tenant_id = coalesce((SELECT s.parent_id FROM platform.sandbox s WHERE s.tenant_id = tenant), tenant)
               AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
               AND (r.state IN ('disabled', 'decommissioned')
                    OR a.region IS DISTINCT FROM (SELECT d.region FROM platform.deployment_region d))) THEN
    RAISE EXCEPTION 'tenant rejected: not-resident' USING ERRCODE = '28000';
  END IF;
  RETURN tenant;
END
$$;

COMMIT;
