# Idempotency and concurrency

- **Request key:** unique per workspace and requester, under an advisory lock. Same key and request returns the action; different request is refused.
- **Workflow:** one action per run and step (unique index).
- **Duplicate window** (per endpoint, off by default): an identical request while one is open or succeeded is denied `duplicate_request`.
- **Provider:** the action id is the idempotency key. Internal protection does not make the external effect happen exactly once; only the receiver can.
- **Claim:** `FOR UPDATE SKIP LOCKED`, committed before the call. **Fence:** an answer is recorded only for the attempt that was claimed.
- **Unknown:** never resent unless the endpoint is declared idempotent.
- Callbacks are unique by message id; a lookup is leased by moving its next time first.
