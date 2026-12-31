# Performance

**Nothing measured.** Watch first: the worker's claim query now calls `app.authz_action_ready` for each waiting action until it finds one to send, and the enforced path runs `app.authz_blockers` several times. Decision lists are limited to 100 rows.
