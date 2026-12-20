# Requirements Traceability Matrix

> **Phase 1 note (2026-12-20, proposed, pending approval):** Superseded by `docs/phase-1/11-traceability.md`; the TC identifiers here name no existing test.

Deliverable 37 and directive §14.1. Chain: mission objective → stakeholder need → system requirement → program and phase requirement → component and contract → data entity → security control → test case → evidence → release gate.

**No test has been written or run.** Test IDs are reserved names; the evidence column is empty on purpose.

## Stakeholder needs

| ID | Actor | Need |
|---|---|---|
| SN-1 | Customer | get my issue actually fixed and be told the truth about it |
| SN-2 | Customer | have my data seen only by those entitled to it |
| SN-3 | Support agent | see reliable context and do less repetitive work |
| SN-4 | Supervisor | approve, limit and stop actions |
| SN-5 | Tenant administrator | configure safely without breaking platform rules |
| SN-6 | Auditor | reconstruct what happened and why |
| SN-7 | Platform operator | detect, recover and change safely |
| SN-8 | Project Owner | accept releases on evidence and control commercial use |

## Matrix

| Requirement | Objective | Need | Program / phase items | Component and contract | Data entity | Threat or control | Test case | Evidence | Release gate |
|---|---|---|---|---|---|---|---|---|---|
| SR-01 | Q | SN-8 | I: P01-W08 P01-W10 | docs | Baseline | change control | TC-01 (planned) | none | I exit |
| SR-02 | MO-2 | SN-7 | I: P02-W04 P02-W09 | all | Module boundary | T-03 | TC-02 (planned) | none | I exit |
| SR-03 | MO-3 | SN-2 | I: P03-W01 P03-W02 | all | Threat record | all T | TC-03 (planned) | none | I exit |
| SR-04 | Q | SN-7 | I: P04-W04 P04-W09 | repository | Build artifact | T-13 | TC-04 (planned) | none | I exit |
| SR-05 | MO-3 | SN-2 | II: P05-W04 P05-W08 | S12, all | Tenant | T-01 T-02 T-19 | TC-05 (planned) | none | II exit |
| SR-06 | Q | SN-5 | II: P05-W02 P05-W07 | S12 | Tenant | lifecycle control | TC-06 (planned) | none | II exit |
| SR-07 | MO-2 | SN-5 | II: P06-W03 | identity | Permission | T-01 | TC-07 (planned) | none | II exit |
| SR-08 | MO-5 | SN-6 | II: P06-W06 P06-W10 | identity | Privileged grant | break-glass expiry | TC-08 (planned) | none | II exit |
| SR-09 | MO-5 | SN-6 | II: P07-W04 P07-W07 | schemas | All aggregates | constraints | TC-09 (planned) | none | II exit |
| SR-10 | MO-2 | SN-1 | II: P07-W06 | schemas | Aggregate version | T-07 | TC-10 (planned) | none | II exit |
| SR-11 | MO-1 | SN-1 | II: P08-W01 P08-W03 | S1, IF-02 | Interaction | T-05 T-14 T-20 | TC-11 (planned) | none | II exit |
| SR-12 | MO-5 | SN-6 | II: P08-W04 P08-W05 | IF-03 | OutboxEvent | outbox | TC-12 (planned) | none | II exit |
| SR-13 | MO-3 | SN-2 | III: P09-W03 P09-W04 | S2 | IdentifierLink | T-06 | TC-13 (planned) | none | III exit |
| SR-14 | MO-1 | SN-3 | III: P10-W07 P10-W10 | S3, S6 | Extraction | T-03 | TC-14 (planned) | none | III exit |
| SR-15 | MO-3 | SN-2 | III: P11-W04 P11-W06 | S4 | DocumentVersion | T-04 T-11 | TC-15 (planned) | none | III exit |
| SR-16 | MO-2 | SN-7 | III: P12-W01 P12-W06 | S5, IF-04 | ModelInvocation | T-14 | TC-16 (planned) | none | III exit |
| SR-17 | Q | SN-2 | III: P12-W09 | S5 | ModelInvocation | T-15 T-16 | TC-17 (planned) | none | III exit |
| SR-18 | MO-2 | SN-2 | III: P13-W04 P13-W05 | IF-05 | ToolCall | T-03 | TC-18 (planned) | none | III exit |
| SR-19 | MO-2 | SN-4 | III: P13-W11 | S6, S7 | Recommendation | T-03 | TC-19 (planned) | none | III exit |
| SR-20 | MO-1 | SN-8 | III: P14-W08 P14-W09 | S5 | EvaluationRun | release gate | TC-20 (planned) | none | III exit |
| SR-21 | MO-2 | SN-4 | IV: P15-W02 P15-W09 | S7, IF-06 | Decision | fail closed | TC-21 (planned) | none | IV exit |
| SR-22 | MO-2 | SN-4 | IV: P16-W04 P16-W05 | S7, IF-07 | Approval | T-08 T-18 | TC-22 (planned) | none | IV exit |
| SR-23 | MO-2 | SN-4 | IV: P16-W08 | S7 | StopSwitch | emergency stop | TC-23 (planned) | none | IV exit |
| SR-24 | MO-1 | SN-1 | IV: P17-W02 P17-W11 | S8 | WorkflowInstance | T-09 | TC-24 (planned) | none | IV exit |
| SR-25 | MO-2 | SN-1 | IV: P18-W05 P18-W09 | S9 | ActionAttempt | T-09 | TC-25 (planned) | none | IV exit |
| SR-26 | MO-1 | SN-1 | IV: P18-W07 | S9, IF-10 | Verification | INV-05 | TC-26 (planned) | none | IV exit |
| SR-27 | MO-2 | SN-4 | IV: P18-W04 | S9, IF-08 | CredentialRef | T-10 | TC-27 (planned) | none | IV exit |
| SR-28 | MO-5 | SN-6 | IV: P19-W02 P19-W10 | S10, IF-09 | LedgerEntry | T-12 | TC-28 (planned) | none | IV exit |
| SR-29 | MO-1 | SN-1 | V: P20-W06 P20-W10 | Case | Case | INV-05 | TC-29 (planned) | none | V exit |
| SR-30 | MO-2 | SN-4 | V: P21-W05 P21-W06 | web | Approval | T-17 T-18 | TC-30 (planned) | none | V exit |
| SR-31 | Q | SN-3 | V: P21-W10 | web | Workspace view | accessibility | TC-31 (planned) | none | V exit |
| SR-32 | MO-2 | SN-5 | V: P22-W02 P22-W03 | S9 | Connector | T-10 T-11 | TC-32 (planned) | none | V exit |
| SR-33 | MO-2 | SN-5 | V: P23-W08 | S12 | ConfigVersion | platform floors | TC-33 (planned) | none | V exit |
| SR-34 | MO-1 | SN-1 | V: P24-W03 P24-W09 | S1, S2 | Conversation | consent | TC-34 (planned) | none | V exit |
| SR-35 | MO-4 | SN-8 | V: P25-W01 P25-W10 | S11 | MetricDefinition | claim discipline | TC-35 (planned) | none | V exit |
| SR-36 | MO-5 | SN-2 | VI: P26-W02 P26-W03 | S12, S10 | RetentionRule | erasure | TC-36 (planned) | none | VI exit |
| SR-37 | Q | SN-7 | VI: P27-W01 P27-W04 | S12 | Incident | alerting | TC-37 (planned) | none | VI exit |
| SR-38 | MO-2 | SN-7 | VI: P27-W06 P27-W08 | all | Backup | reconcile before resume | TC-38 (planned) | none | VI exit |
| SR-39 | Q | SN-8 | VI: P28-W03 P28-W06 | S12 | Entitlement | server enforcement | TC-39 (planned) | none | VI exit |
| SR-40 | Q | SN-8 | VI: P28-W04 P28-W05 | S12 | UsageRecord | idempotency | TC-40 (planned) | none | VI exit |
| SR-41 | Q | SN-2 | VII: P29-W02 P29-W03 | deployment | Region assignment | residency | TC-41 (planned) | none | VII exit |
| SR-42 | Q | SN-5 | VII: P29-W09 | IF-01 | API version | compatibility | TC-42 (planned) | none | VII exit |
| SR-43 | Q | SN-8 | VIII: P30-W01 P30-W02 | all | Evidence package | independence | TC-43 (planned) | none | VIII exit |
| SR-44 | Q | SN-8 | VIII: P30-W15 | governance | Release decision | owner sign-off | TC-44 (planned) | none | VIII exit |
