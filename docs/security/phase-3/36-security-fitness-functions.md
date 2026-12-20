# Security Fitness Functions

| Field | Value |
|---|---|
| Document ID | P3-D36 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Extend Phase 2 FF-01 to FF-27. A check that fails often for harmless reasons is tuned or removed, not bypassed; exceptions need approval, an expiry of at most 90 days and reassessment. Only SF-06 has an executable form that has run locally; SF-01 to SF-04 and SF-14 run on the reference schema.

| ID | Detects | Runs | Failure | Blocks CI | Owner | Exception | Status |
|---|---|---|---|---|---|---|---|
| SF-01 | Tenant table lacks tenant_id, policy, FORCE or exact predicate | Catalogue queries on a migrated database | Any row returned | Yes | Data owner | Time-boxed ADR, 30 days max | Reference only |
| SF-02 | Unique index or foreign key without tenant_id | Same | Any row | Yes | Data owner | Same | Reference only |
| SF-03 | View without security_invoker, materialized view, definer function | Same | Any row | Yes | Data owner | Same | Reference only |
| SF-04 | Runtime role with privilege attribute or membership | Same | Any row | Yes | Platform | None | Reference only |
| SF-05 | Route without authorization test | Route list versus matrix | Missing entry | Yes | Feature owner | Public route list reviewed | Not built |
| SF-06 | Secrets in history or tree | scan_secrets.py | Any finding | Yes | Author | Allow comment with reviewer, expires | Workflow written |
| SF-07 | Vulnerable dependency | Scanner | High or critical with fix | Yes for high | Feature owner | Written risk acceptance | Not built |
| SF-08 | Container runs as root or unpinned | Image check | Any | Yes | Platform | ADR | Not built |
| SF-09 | Infrastructure misconfiguration | IaC scan | High | Yes | Platform | Risk acceptance | Not built |
| SF-10 | AI tool without contract or authorization | Registry versus tool list | Any | Yes | AI owner | None | Not built |
| SF-11 | Personal data in logs | Log scan with canaries | Any canary | Yes | Author | None | Not built |
| SF-12 | Security event missing for sensitive operation | Test asserts event | Missing | Yes | Feature owner | None | Not built |
| SF-13 | Unsigned or unpinned build | Provenance check | Any | Yes after pilot | Platform | ADR | Not built |
| SF-14 | Exploit regression suite | Per finding | Any failure | Yes | Finding owner | None | Reference only |
