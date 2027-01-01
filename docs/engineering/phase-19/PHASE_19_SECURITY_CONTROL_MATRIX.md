# Controls

| Control | Where | Verified |
| --- | --- | --- |
| Only sealing writes the chain | grants, `ledger.seal` | No |
| Append-only | `ledger.append_only`, `payload_guard` | No |
| Person checks | `person_guard`, `discrepancy_guard` | No |
| Isolation | RLS policies | No |
| Chain and record digests | SQL and `chain.ts` | No |
| Signed anchored checkpoints | `apps/ledger` | No |
| Access and export recording | `ledger.access`, `ledger.export` | No |
| Hold blocks erasure | `person_guard` | No |
