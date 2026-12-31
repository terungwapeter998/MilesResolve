# Evaluation

Order, in `domain/engine.ts`: known operation; principal and membership; permission; resource exists; rule enabled; machine allowed; requester (actions); business decision; second factor; approvals; business conditions; permit.

The record keeps outcome, reason codes, risk and its factors, required controls, rule version, engine version and fingerprint. `app.authz_blockers` then says, at any later moment, what stands in the way now.

`AUTHORIZATION_SERVICE_UNAVAILABLE` is a named outcome that nothing records: if the database cannot be read, the request fails with an error and no permit exists.
