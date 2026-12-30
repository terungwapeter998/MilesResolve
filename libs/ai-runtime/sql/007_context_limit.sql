-- migration: 007_context_limit
-- domain: BC-07 ai-runtime
-- purpose: a model may declare the most input it takes, so that a longer request is not sent to it
-- compatibility: expand
-- recovery: reversible: drop the column
-- tenant-impact: low
-- security-review: Phase 12 forensic finding F11; independent review pending

BEGIN;

ALTER TABLE ai.model ADD COLUMN max_input_tokens integer CHECK (max_input_tokens > 0); -- NULL: not declared, not checked

COMMIT;
