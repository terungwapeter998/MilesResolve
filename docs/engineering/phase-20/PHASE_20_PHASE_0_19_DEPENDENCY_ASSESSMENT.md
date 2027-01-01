# Dependencies

"Seen" means read in source; none was verified by running it in this phase.

| Phase | Used for | State | Note |
| --- | --- | --- | --- |
| 0 to 4 | Rules and delivery | seen | |
| 5, 6 | Tenant token, row security, permissions, membership | seen | Four permissions added |
| 7 | Customer entity reference | seen | Merged customers are not followed |
| 8 | Messages in, one event out | seen | Intake polls receipts; `case.state_changed` has no consumer |
| 9 | `interaction_customer` | seen | No verification request flow |
| 10 | Interpretations shown as suggestions | seen | Not applied automatically |
| 11 | Knowledge search | seen | |
| 12, 13 | Cited drafts and agent handoffs | seen | Handoffs stay separate from cases |
| 14 | AI evaluation | not integrated | |
| 15, 16 | Rules and authorization of actions | seen | Through the action path only |
| 17 | Workflows | not integrated | Timers are a database sweep |
| 18 | Customer messages and external actions | seen, never run | |
| 19 | Evidence | seen, never run | Triggers on case tables |
