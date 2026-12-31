# Disaster recovery

Workflow state is in PostgreSQL and follows its backup. **Restore not exercised.** After a restore, disable `ai.workflow_switch` and action sending until actions sent after the backup point have been checked with the receiving systems, or they may be sent again.
