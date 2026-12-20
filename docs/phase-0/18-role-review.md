# Review by Engineering Responsibility

Directive §1. **One AI agent applied these as review lenses. This is self-review, not independent audit**; roles 22–24 cannot be independent of the author and remain unfilled (OD-10).

| # | Responsibility | Reflected in | Main concern that remains |
|---|---------------|--------------|---------------------------|
| 1 | Chief Software Architect | `03`, ADR-001, 002 | Boundaries are only as good as the CI rules |
| 2 | Chief Systems Architect | `02` §5, `15` | External behaviour unproven |
| 3 | Distributed Systems | `09` §2, `16` §2 | External effects cannot be exactly-once by design alone |
| 4 | Data Architect | `15` §2 | Entity model is a baseline only |
| 5 | Database Architect | ADR-003 | RLS operational discipline |
| 6 | Data Engineering | Phase 8, 25 | No volumes |
| 7 | Decision Intelligence | Phases 15, 25 | Policy representation open |
| 8 | AI Systems | `09` §3, Phases 12–13 | Persuasive drafts can mislead approvers |
| 9 | AI Evaluation | Phase 14 | No representative data |
| 10 | API and Platform | ADR-011, `03` §6 | Contracts not specified |
| 11 | Multi-Tenant SaaS | Phase 5 | Noisy neighbours untested |
| 12 | Security | `08` | Customer impersonation (T-06) |
| 13 | Zero Trust | `08` §1, P03-W05 | Single process shares memory |
| 14 | Privacy and Governance | `08` §2, ADR-009 | Jurisdictions unknown |
| 15 | Data Reliability | `09` §1, Phase 27 | No RPO or RTO |
| 16 | Integration | Phase 22, `16` §2 | Vendor facts partly checked |
| 17 | Workflow and Execution | Phases 17–18 | Engine undecided |
| 18 | Frontend and HCI | Phase 21 | No user research |
| 19 | Observability and SRE | `09` §5, Phase 27 | No on-call capacity |
| 20 | DevSecOps | Phase 4 | Branch protection unverified |
| 21 | QA and Verification | `10`, `17` | No test case written |
| 22 | Adversarial Security Auditor | Findings below | Independent assessor needed |
| 23 | Data Integrity Auditor | Findings below | Independent assessor needed |
| 24 | Architecture Assurance | `12` | Independent assessor needed |

## Self-review findings

| ID | Defect found in the earlier draft | Correction |
|----|-----------------------------------|------------|
| F-1 | Idempotency key derived from the authorized action: a second approval after an unknown outcome would get a new key and could refund twice | Key belongs to the business intent; one open intent per order and action type (`03` §1, P18-W03) |
| F-2 | "Only the gateway holds write credentials" is unenforceable in one process | Write credentials are loaded only by the worker process with its own database role (`03` §1) |
| F-3 | RLS does not filter referential-integrity or unique checks, which can reveal another tenant's keys | `tenant_id` in every key and foreign key (ADR-003, `15` §2) |
| F-4 | Webhook tenant attribution may rely on headers that the body HMAC does not cover | T-20 and cross-check |
| F-5 | Design relied on webhooks arriving | Reconciliation polling (T-19, `16` §2) |
| F-6 | Twelve subsystems, ADRs, traceability and verification records lacked mandated fields; phase work items were compressed | `14`, `05`, `13`, `17`, `programs/work-items.md` |

**Residual after F-2:** API and worker run the same codebase, so a compromised build affects both.
