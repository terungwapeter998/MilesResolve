# Outbox and inbox

A move and the action it requests are one transaction. `workflow.run_finished` goes into the Phase 8 outbox (`app.event`) from the database trigger that records the ending. Event steps read `app.event` directly, so no inbox is needed.
