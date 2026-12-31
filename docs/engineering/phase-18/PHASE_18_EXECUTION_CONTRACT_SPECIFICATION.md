# Receiver contract `signed_https` v1

**Signature** (all three directions): headers `x-mr-message-id`, `x-mr-timestamp`, `x-mr-signature = v1=hex(HMAC-SHA256(secret, "v1.<timestamp>.<message id>.<body>"))`, secret at least 32 bytes, 5-minute tolerance.

**Send** to `url`: `{"id","type","arguments"}`, message id = action id, `idempotency-key` = action id. 2xx means accepted, nothing more.

**Status** to `status_url`: `{"id","type","query":"status"}`, message id `status:<id>`. Answer 200, at most 4 KiB: `{"id","status":"completed"|"failed"|"pending"|"not_found","reference"?}`. Anything else establishes nothing.

**Callback** to `/callbacks/v1/actions/<tenant>/<type>`: `{"id","status":"completed"|"failed"|"pending","reference"?}`. 202 stored, 200 repeat, 401 unauthenticated, 422 unusable.

Per operation: fields are in `ai.operation_type`; approvals, amount and daily limits in the workspace rule; retry, verification and duplicate window in the endpoint.
