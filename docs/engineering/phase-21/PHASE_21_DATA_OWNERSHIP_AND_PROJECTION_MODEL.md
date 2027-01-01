# Data

New: `case_request`, `case_mention`, `case_draft`, `support_sweep` (support); `workspace_person`, `workspace_preference`, `workspace_settings`, `case_review`, `assist_feedback` (workspace). All workspace-keyed with forced row security. No projections, copies of customer data or caches.

Retention: drafts deleted when the customer is erased. **Not erased:** request text, review coaching, feedback reasons, names. No age-based retention. The ledger holds digests of free text.
