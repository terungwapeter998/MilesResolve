# Unknown outcomes

Arise from: no answer after the request may have left, ambiguous status, server error, worker stopped (10 minutes), verification window used up, checking stopped, retries cancelled.

Recovery: the record stays; nothing is resent (except declared-idempotent retries); where verification is configured it is looked up and callbacks are accepted until the window closes; otherwise a person reconciles with a written account. Workflows wait (`needs_attention`) and undo runs are refused until settled.

Limit: an action that becomes unknown by cancelling its retries is not scheduled for lookup; a callback can still settle it.
