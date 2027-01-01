# Current state before Phase 28

Basis: repository reading on branch `phase-11-knowledge`. Nothing was executed.

| Finding | Status | Evidence |
|---|---|---|
| Tenant registry with lifecycle states | Verified in source | `libs/tenant-context/sql/002_tenant_registry.sql` |
| `app.current_tenant()` refuses a non-active workspace | Verified in source | same; so commercial suspension cannot reuse tenant suspension |
| Subscriptions, plans, entitlements, invoices, payments | Missing | no tables or code found; Phase 21 recorded entitlements as not implemented |
| Usage metering requirement | Proposed only | `docs/phase-1` MRS-SYS-013 |
| AI cost limits and workspace budgets | Verified in source | `libs/ai-runtime/sql`; operator cost control, not billing |
| Two-person approval, operator second factor | Verified in source | `events.authenticate_operator`, approval module |
| Evidence ledger | Verified in source | `libs/ledger/sql/001_evidence_ledger.sql` |
| Whether Phases 19–27 work | Unknown | written, never run, uncommitted |

No existing commercial data, so there was nothing to migrate or preserve.
