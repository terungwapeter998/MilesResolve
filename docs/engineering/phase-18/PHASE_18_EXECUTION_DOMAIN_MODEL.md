# Domain model

- **Type:** operation name and argument fields. **Rule:** per workspace, versioned. **Endpoint:** address, secret reference, idempotency, verification mode, windows, adapter.
- **Operation:** arguments, digests, state, attempts, request key, evidence level, verification schedule, disputed flag.
- **Attempt**, **decision**, **approval:** as before.
- **Evidence:** what a lookup or callback said. **Callback:** an authenticated message, stored once. **Verification:** a person's finding. **Health:** consecutive failures of a destination.

Evidence levels: `acknowledged` (accepted by the receiver), `verified` (it said what became of it), `attested` (a person established it).
