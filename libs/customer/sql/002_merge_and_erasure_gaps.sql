-- migration: 002_merge_and_erasure_gaps
-- domain: BC-04 customer
-- purpose: erasure names the living record; a merge never strands a verification; reversal restores set-aside comparisons
-- compatibility: contract
-- recovery: reversible: drop the three triggers and their functions
-- tenant-impact: low
-- security-review: Phase 10 audit of Phase 9; independent review pending
-- dynamic-sql-reviewed: none; EXECUTE appears only as a trigger clause
-- Requires customer 001. Added as separate triggers, run by name after the existing guard of the same event, so the
-- originals stay as reviewed.

BEGIN;

-- Erasing a merged-away record would report success while its identifiers and facts stayed on the survivor.
CREATE FUNCTION identity_resolution.erase_living_record() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.customer_entity c
                 WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.customer_id AND c.state = 'active' FOR UPDATE) THEN
    RAISE EXCEPTION 'erasure: name the active record; a merged one is erased with its survivor' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER erase_living_record BEFORE INSERT ON app.customer_erasure
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.erase_living_record();

-- A value both records hold stays with each. If only the record going away has it verified, nothing would use that
-- verification and the survivor could never gain it, so the merge is made in the other direction instead.
CREATE FUNCTION identity_resolution.merge_keeps_verification() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.customer_identifier i JOIN app.customer_identifier d
               ON d.tenant_id = i.tenant_id AND d.kind = i.kind AND d.namespace = i.namespace AND d.value = i.value
             WHERE i.tenant_id = NEW.tenant_id AND i.customer_id = NEW.source_id AND d.customer_id = NEW.survivor_id
               AND i.state = 'verified' AND d.state = 'observed') THEN
    RAISE EXCEPTION 'merge: the record to be merged away holds a verification; merge the other way round' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER merge_keeps_verification BEFORE INSERT ON app.customer_merge
  FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_keeps_verification();

CREATE FUNCTION identity_resolution.merge_reopen() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.duplicate_candidate d SET state = 'open'
    WHERE d.tenant_id = NEW.tenant_id AND d.state = 'superseded' AND NEW.source_id IN (d.customer_a, d.customer_b)
      AND (SELECT count(*) FROM app.customer_entity c WHERE c.tenant_id = d.tenant_id
           AND c.id IN (d.customer_a, d.customer_b) AND c.state = 'active') = 2;
  RETURN NULL;
END
$$;
-- after merge_restore, which makes the source active again
CREATE TRIGGER merge_zreopen AFTER UPDATE ON app.customer_merge FOR EACH ROW EXECUTE FUNCTION identity_resolution.merge_reopen();

COMMIT;
