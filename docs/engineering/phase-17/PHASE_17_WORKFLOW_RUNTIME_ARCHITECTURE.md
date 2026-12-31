# Runtime

The worker lists workspaces with work, then open runs. For each run, one transaction: lock the row, gather facts, `next()` chooses a move, the database checks it, and for an action step the action is requested in the same transaction.

If that transaction fails, a second one records the fault.
