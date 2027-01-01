# Tenant isolation

Forced row security on every ledger table; the workspace is inside each record digest; one chain per workspace; exports and cases are workspace rows. The platform chain uses the nil id, which no token can carry.

`mr_maintenance` can read all workspaces' records and payloads, to seal and verify, including suspended ones. That widens what the runner login can see: identifiers, states, reason codes and annotation text. `mr_ledger` cannot log in.

Exports include digests (not content) of other records of the same workspace. **Untested.**
