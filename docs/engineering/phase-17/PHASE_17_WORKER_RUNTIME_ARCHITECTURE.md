# Worker

`FOR UPDATE SKIP LOCKED` gives one runner a run for the length of a move; the state machine refuses a stale move. No lease or fencing token is needed because no work happens outside the transaction. Sending actions is the execution module's job, unchanged.

A run is moved at most one step per pass.
