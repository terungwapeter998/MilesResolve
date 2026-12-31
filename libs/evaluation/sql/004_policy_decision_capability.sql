-- migration: 004_policy_decision_capability
-- domain: evaluation
-- purpose: Phase 15. Decision policies can be evaluated against datasets like any other capability.
-- compatibility: expand
-- recovery: reversible: restore the previous constraint once no dataset uses policy_decision
-- tenant-impact: low
-- note: the check constraint is dropped and recreated with one more allowed value
-- Requires evaluation 001. Applied as a superuser.

BEGIN;

ALTER TABLE app.eval_dataset DROP CONSTRAINT eval_dataset_capability_check;
ALTER TABLE app.eval_dataset ADD CONSTRAINT eval_dataset_capability_check CHECK (capability IN
  ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_plan', 'agent_compose', 'conversation_summary',
   'knowledge_retrieval', 'identity_decision', 'policy_decision'));

COMMIT;
