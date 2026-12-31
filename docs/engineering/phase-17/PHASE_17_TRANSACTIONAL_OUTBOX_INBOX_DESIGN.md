# Outbox and inbox

Not needed by what is built: a move and the action it requests are one transaction, and nothing is published to a broker. If workflow events are added, publish them with `libs/events` in the move's transaction.
