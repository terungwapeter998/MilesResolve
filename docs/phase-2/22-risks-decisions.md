# Risk and Unresolved Decision Register

| Field | Value |
|---|---|
| Document ID | P2-D49 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | See 17-adrs.md |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 49.

## Risks

| ID | Risk | Likelihood | Impact | Treatment |
|---|---|---|---|---|
| P2-RISK-01 | Module ownership is not enforced by the database at run time | Medium | High | FF-01, FF-05; review |
| P2-RISK-02 | One database is one failure domain for operations and evidence | Medium | High | Backups, checkpoints, drills; owner acceptance |
| P2-RISK-03 | A sole owner cannot separate duties for infrastructure access | High | High | Second trusted person or accepted risk |
| P2-RISK-04 | Providers may not support the verification the design relies on | Medium | High | Spike before Phase 18 |
| P2-RISK-05 | Architecture and review share one author | High | High | Independent review |
| P2-RISK-06 | Sixteen modules may be more structure than a small team can carry | Medium | Medium | Modules are folders until needed; review at Program II exit |
| P2-RISK-07 | Fitness functions are specified but may not be built | Medium | High | Make FF-01 to 04 an exit condition of Phase 4 |

## Unresolved decisions

P2-DEC-01 and P2-DEC-05 are done ([record](24-approval-record.md)). The rest are open, except that reviewers are designated and P2-RISK-03 is accepted until the pilot ([25-risk-acceptance.md](25-risk-acceptance.md)).

| ID | Decision | When |
|---|---|---|
| P2-DEC-01 | Accept this architecture baseline and ADRs 001, 003, 004, 011, 016 to 029 and the Phase 2 versions of 005 and 012 | After independent review |
| P2-DEC-02 | Name architecture and security reviewers | Before Program I exit |
| P2-DEC-03 | Accept P2-RISK-02 and P2-RISK-03 | Before Program II |
| P2-DEC-04 | Policy representation (ADR-007) and workflow engine (ADR-005) | Phases 15 and 17 |
| P2-DEC-05 | README wording (F2-03) | Any time |

Phase 1 and Phase 0 open items (identity verification method, OD-06, OD-09, OD-11) remain.
