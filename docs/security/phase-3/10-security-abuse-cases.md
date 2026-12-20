# Security Abuse Cases

| Field | Value |
|---|---|
| Document ID | P3-D10 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| ID | Actor | Misuse or accident | Expected platform response |
|---|---|---|---|
| AB-01 | Anonymous | Credential stuffing | Rate limit, lockout delay, alert |
| AB-02 | Anonymous | Floods webhook endpoint | Reject unsigned early; size and rate limits |
| AB-03 | Tenant user | Splits one refund into many under the limit | Cumulative limit (MRS-DEC-008) |
| AB-04 | Tenant user | Requests and approves own action | Refused (MRS-DEC-009) |
| AB-05 | Tenant administrator | Loosens policy, acts, restores it | Policy versioned and recorded; platform floors hold |
| AB-06 | Tenant administrator | Creates second account to approve own action | Cannot be fully prevented; flag shared identity signals |
| AB-07 | Compromised account | Bulk export | Permission, record, volume alert |
| AB-08 | Platform operator | Reads customer content out of curiosity | Grant required; access recorded and reviewed |
| AB-09 | Platform operator, accidental | Restores a backup into an open environment | Restore is controlled; no real data outside production |
| AB-10 | Compromised integration | Sends false delivery or payment events | Read back from system of record before money |
| AB-11 | External system | Times out after performing the action | Outcome unknown; verify, never blind retry |
| AB-12 | Model provider | Changes model behaviour silently | Pin versions; release evaluation (MRS-AI-007) |
| AB-13 | Content author | Hides instructions in a document or ticket | Content treated as data; no authority path |
| AB-14 | Compromised workload | Uses its database role to sweep tenants | Least grants; ADR-030; volume detection |
| AB-15 | Developer, accidental | Commits a secret or real customer data | Ignore rules, scanner, synthetic data only |
| AB-16 | AI coding agent | Changes a security control while doing other work | Protected main, review of security paths, tests |
