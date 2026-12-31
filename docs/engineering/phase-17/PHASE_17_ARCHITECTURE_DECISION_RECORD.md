# Architecture decisions

1. **Extend the database state machine.** Rejected: a second engine, giving two sources of workflow state.
2. **One transaction per move**, with the run row locked. A crash leaves the run unmoved; no leases to expire.
3. **Fixed step kinds, no code in definitions.** Rejected: scripted or tenant-supplied activities.
4. **The runner polls.** Rejected for now: event-driven wake-up.
5. **Compensation is a new run, started by a person**, and its actions are approved like any others. Rejected: automatic reversal.
6. **A suspended or ended run holds its unsent actions**, because the runner may not cancel them.
7. **Existing definitions are active** without any data change; only a new table marks drafts and retired versions.

One author; no independent review.
