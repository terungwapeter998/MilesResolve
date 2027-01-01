# Phase 24: observability

Logs `continuity.run_failed` and `continuity.message_failed`. Gauges `mr_continuity_waiting`,
`mr_continuity_waiting_oldest_seconds`, `mr_continuity_held_by_people`, `mr_continuity_doubtful_last_day`. One alert,
on messages waiting 15 minutes. **No traces or SLOs.**
