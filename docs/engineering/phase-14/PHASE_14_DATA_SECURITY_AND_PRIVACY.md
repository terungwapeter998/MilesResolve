# Data security and privacy

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- Forced row security on all eleven tables, one policy per table for `mr_app`; no other role is granted access.
- Writes require a principal and a permission in triggers. Reads are checked by permission in application code only: any
  `mr_app` session in the workspace can select the rows.
- Model outputs of evaluation cases are stored (capped at 16 kB); rejected raw answers are not.
- The ledger (`app.ai_event`) records actions, not case content.
- CLI holds the token signing key, so whoever runs it on that host is trusted as far as the key allows.
- Not built: export control beyond read permission, retention purge, erasure of evaluation data, encryption beyond the database's.
