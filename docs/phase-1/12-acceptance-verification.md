# System Acceptance, Mission Validation and Verification Strategy

| Field | Value |
|---|---|
| Document ID | P1-D23, D29, D30 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 11-traceability.md |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 23, 29 and 30; directive §17. Phase 1 defines the model; later programs produce the evidence. **No evidence exists yet.**

## 1. System acceptance criteria

Each passes only with the evidence shown, tied to a commit, including negative cases, reviewed by someone other than the implementer.

| # | MilesResolve can | Expected evidence | Program |
|---|---|---|---|
| 1 | Correctly identify tenant context | Cross-tenant and binding test report | II |
| 2 | Enforce user and service authorization | Permission matrix results | II |
| 3 | Preserve customer identity integrity | False-merge report | III |
| 4 | Process customer interactions reliably | Duplicate, crash and loss tests | II |
| 5 | Retrieve authorized and relevant knowledge | Retrieval evaluation and isolation tests | III |
| 6 | Produce validated AI recommendations | Evaluation report against approved thresholds | III |
| 7 | Prevent AI from bypassing business authority | Forgery and injection red-team report | III, IV |
| 8 | Apply deterministic policies | Replay and property test report | IV |
| 9 | Enforce required human approvals | Approval negative tests | IV |
| 10 | Execute consequential operations through controlled workflows | Gateway bypass tests and workflow records | IV |
| 11 | Prevent unsafe duplicate effects | Simulator and sandbox duplicate report | IV |
| 12 | Preserve uncertain external states | Lost-response report | IV |
| 13 | Verify external outcomes | No-effect report and sandbox read-back | IV |
| 14 | Preserve attributable evidence | Completeness and tamper verification | IV |
| 15 | Recover from failures | Fault injection and restore drill records | IV, VI |
| 16 | Provide accurate customer communication | State-by-message tests | IV, V |
| 17 | Support human investigation | Reconstruction exercise | V |
| 18 | Produce trustworthy operational analytics | Recomputation report | V |
| 19 | Maintain tenant separation | Full two-tenant adversarial suite, independently repeated | II, VIII |
| 20 | Support governed platform operations | Change records, access reviews, drills | VI |

Program VIII independently repeats the critical items.

## 2. Mission validation strategy

Validation asks whether the mission is achieved, not only whether requirements are met.

1. Before a pilot: baseline manual triage time, handling effort, resolution and reopen rates per case type.
2. Shadow mode: proposals compared with agent decisions; no customer or external effect.
3. Controlled pilot: read-only first, then human-approved actions within caps; five brands is the E-04 aim.
4. Measure OBJ-01 to OBJ-18 and MS-01 to MS-10 against baseline with stated denominators and windows.
5. Review every mission failure condition (MF-01 to MF-12); any Critical event suspends promotion.
6. Owner decides to continue, change or stop. Targets set from baselines are approved before the measurement period.

## 3. System-level verification strategy

| Level | Applies to | Environment |
|---|---|---|
| Static and architecture checks | Boundaries, secrets, dependencies, money types | CI |
| Unit and property tests | Policy, state machines, limits | CI |
| Database tests | Constraints, row security | Real database in CI |
| Contract and integration | APIs, events, connectors | CI, provider sandbox |
| Adversarial | Tenancy, authorization, injection | CI and staging |
| Fault and recovery | Workflows, dependencies, restore | Simulator, staging |
| AI and retrieval evaluation | Models, prompts, tools | Versioned datasets |
| Performance, accessibility, usability | Quality attributes | Production-like |
| End to end | Scenarios SC-01 to SC-20 | Staging |
| Independent assurance | Critical requirements | Program VIII |

Rules: a security test must be seen to fail with its control removed; criteria are fixed before results; a mock is not the only evidence for database or provider behaviour; inspection and demonstration results are signed records. Phase 1's own documents are checked in `18-verification-report.md`.
