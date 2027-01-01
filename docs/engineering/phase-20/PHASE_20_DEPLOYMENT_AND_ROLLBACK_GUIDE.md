# Deployment

1. Disposable database first: `tools/db/migrate.py`, then run the existing suites.
2. Deploy console, worker and ledger together.
3. Grant roles (`support_agent`, `support_manager`).
4. Set up queues, members, categories, calendars, service levels.
5. To reply: an operator enables `support.message_send`; the workspace sets its rule and destination under Actions.
6. Switch intake on.

**Roll back:** switch intake off and disable the message type. The migration is not reversed.
