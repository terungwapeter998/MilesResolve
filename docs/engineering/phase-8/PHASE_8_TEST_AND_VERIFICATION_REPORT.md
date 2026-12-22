# Test and verification report

Status: written by the development agent for this phase; not independently reviewed. Run on one Windows 11 laptop (i5-8265U, 8 GB), PostgreSQL 16, Node 24.19.0, throwaway clusters with default settings. **No Linux or CI run. The container images were never built.**

| Command | Result |
|---|---|
| `npm run verify` | typecheck; 153 unit and 15 architecture tests; 0 violations |
| `run_event_tests.py` | 69 cases, 0 failed |
| `run_rls / signed_context / tenant_registry / identity / data_integrity` | 47, 38, 51, 88, 32 cases, 0 failed |
| `data_dictionary.py --check` | matches |
| `check_migrations, check_workflows, check_no_skips, check_no_tenancy_ceiling, check_pack_reproducible, scan_secrets` | 0 findings |
| `unittest` tools/ci, migrations, release | 31, 21, 15 pass |
| `docker compose -f deploy/compose.yaml config -q` | parses |

## Tests shown to fail without the protection
The first unit tests failed before the code existed. Broken copies of the migrations showed failures for: tenant suspension, ordering, fairness, publisher rights, the delivery guard, the operator session secret and legal hold. Other database cases were written with the code and not seen failing.

## Defects found during verification and fixed
1. Redrive refused every operator (forced row security hid the operator list).
2. Claim time grew with backlog (387 ms at 100,000 pending).
3. Relay or application could skip work without a record; relay could mark it processed; platform login could un-park without a record.
4. Releasing a hold would have overwritten who placed it (found by reading, before it was tested).
5. Platform and maintenance logins could erase content with a plain update, with no sign-in or record (found by an automated security review).

## Performance (small test, default settings, loopback; range over two or more runs on the final or near-final code)
| Load | Throughput | p95 |
|---|---|---|
| intake, 1 client | 33 to 36/s | 43 to 46 ms |
| intake, 16 clients, 200 B | 154 to 232/s | 90 to 132 ms |
| intake, 16 clients, 200 kB | 47 to 61/s | 340 to 860 ms |
| delivery, 1 relay, empty handler | 71 to 114/s | claim 13 to 22 ms |
| delivery, 4 relays | 141 to 421/s | claim 11 to 21 ms |

The variation is large and its cause was not established; the laptop had about 1.8 GB free. No errors in the intake runs. CPU, memory and recovery time were not measured. These figures say nothing about production capacity.
