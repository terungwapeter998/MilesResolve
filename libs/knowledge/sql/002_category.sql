-- migration: 002_category
-- domain: BC-06 knowledge
-- purpose: what kind of document it is, from a fixed list, so that a search can be narrowed
-- compatibility: expand
-- recovery: reversible: drop the column
-- tenant-impact: low
-- A default set until the owner gives theirs. A document is never updated, so its category is chosen when it is created.

BEGIN;

ALTER TABLE app.knowledge_document
  ADD COLUMN category text NOT NULL DEFAULT 'other' CHECK (category IN ('policy', 'procedure', 'product', 'faq', 'other'));

COMMIT;
