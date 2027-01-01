# Phase 26: legal holds

Scope: workspace, one customer (including merged records), or one message. A matter, authority, reason and review date are
required. Placing needs `privacy.manage` and takes effect at once. Release is asked by one person and approved by another
with `privacy.approve`. Rows are never removed.

| Under a hold | Effect |
|---|---|
| Asked erasure of message content or customer record | refused |
| Content expiry and erased-customer purge | held messages skipped |
| Proposals and interpretations of held messages | not emptied by the sweeps |
| Audit and event purges | stopped by any hold in the workspace |
| Customer retention | held customers not due |

**Not covered:** summaries, translations, agent step text, attachments, chat, analytics, the evidence ledger (which has its
own holds), backups, providers. Check these by hand when a hold is placed. A sweep already running may finish first.
