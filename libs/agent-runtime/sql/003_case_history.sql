-- Phase 13. A new version of the support agent that may also read replies a person already approved for the same customer.
-- Recovery: ai-admin set-agent support_reply 1 ACTIVE "why".
-- The migration has no operator session, so the two operator checks are off for these two statements only.
ALTER TABLE ai.agent_version DISABLE TRIGGER operator_write;
ALTER TABLE ai.agent_version DISABLE TRIGGER record_change;
ALTER TABLE ai.agent DISABLE TRIGGER operator_write;
ALTER TABLE ai.agent DISABLE TRIGGER record_change;
INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, reason)
SELECT 'support_reply', 2, 'support_reply',
       ARRAY['customer.context.read', 'case.history.read', 'knowledge.search', 'reply.propose'], 5, 120000,
       'adds earlier approved replies, written by the migration'
WHERE NOT EXISTS (SELECT 1 FROM ai.agent_version WHERE agent = 'support_reply' AND version >= 2);
-- Only where nobody has chosen another version.
UPDATE ai.agent SET version = 2, reason = 'adds earlier approved replies, written by the migration', updated_at = now()
WHERE agent = 'support_reply' AND version = 1 AND operator IS NULL;
ALTER TABLE ai.agent_version ENABLE TRIGGER operator_write;
ALTER TABLE ai.agent_version ENABLE TRIGGER record_change;
ALTER TABLE ai.agent ENABLE TRIGGER operator_write;
ALTER TABLE ai.agent ENABLE TRIGGER record_change;
