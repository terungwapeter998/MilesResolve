# Phase 13 — Traceability

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Invariant | Meaning | Mechanism | Test written (not run) |
|---|---|---|---|
| P13-I001 | Trusted identity | requester from the token; `no_requester` | db: no requester |
| P13-I002 | Trusted tenant | signed token, RLS | db: other tenant |
| P13-I003 | Tenant isolation | forced RLS, no identity arguments | db: other tenant; unit: identity arguments |
| P13-I004 | Definition version | `agent_run.agent_version`, immutable | db: keeps definition |
| P13-I005 | Tool version | `agent_step.tool_version` | none |
| P13-I006 | Model grants nothing | plan validation | unit: hostile plans |
| P13-I007 | Listed is not permitted | `permitted` before each use | unit: authority |
| P13-I008 | Only eligible tools | `eligible`, switches | unit and db: switches |
| P13-I009 | Input checked | `badArguments` | unit: bad arguments |
| P13-I010 | Output checked | `Tool.output`, size | unit: output |
| P13-I011 | Authorization each time | `app.decide`, requester token | db: requester removed |
| P13-I012 | Policy for consequential | not applicable: none exist | unit: categories |
| P13-I013 | Approval binding | not applicable | none |
| P13-I014 | Phase 18 boundary | not applicable: none exist | unit: categories |
| P13-I015 | Evidence | steps, ledger, events | db: good path |
| P13-I016 | No duplicate logical work | one task, run and step | db: fence; unit: already started |
| P13-I017 | Unknown stays unknown | `outcome_unknown`, requires_review | unit: write no answer |
| P13-I018 | Bounded | ceilings, limits | unit and db: limits |
| P13-I019 | No endless loop | one plan, no delegation | unit: repeated step |
| P13-I020 | No overspend | Phase 12 reservation | Phase 12 suites |
| P13-I021 | Legal moves only | code and database table | unit: lifecycle |
| P13-I022 | Final is final | guard | db: not reopened |
| P13-I023 | Cancel is not success | `cancelled` state | unit and db: cancel |
| P13-I024 | Atomic configuration | immutable version, one pointer | db: versions |
| P13-I025 | Memory scoped | no memory | not applicable |
| P13-I026 | Minimum context | purpose, profile only, limits | none |
| P13-I027 | Content cannot change rules | plan before reading | unit: retrieved instruction |
| P13-I028 | No credentials to agent | ports only | arch test |
| P13-I029 | No arbitrary execution | closed tools | unit: unknown tools |
| P13-I030 | Retry safety | no retries of tools | db: paid request not resent |
| P13-I031 | One worker per step | step key | db: fence |
| P13-I032 | Stale worker stops | step and draft fences | db: finished run |
| P13-I033 | Revoked approval | not applicable | none |
| P13-I034 | History kept | no delete, ledger chain | db: never removed |
| P13-I035 | Truthful result | states, "draft awaiting review" | unit: good path |
| P13-I036 | Human control | stop, switches, limits | db: switches |
| P13-I037 | Models through Phase 12 | gateway only | arch test |
| P13-I038 | Knowledge through Phase 11 | `search` | db: withdrawn source |
| P13-I039 | Customer truth untouched | read only | none |
| P13-I040 | No workflow engine | bounded run | not applicable |
| P13-I041 | Admin attributable | `ai.change`, ledger | db: settings |
| P13-I042 | Correlation | task correlation id, trace | none |
| P13-I043 | No content in logs | codes only | none for agent logs |
| P13-I044 | Fail closed | unknown stops | unit: authority, failure |
| P13-I045 | No unverified tool | code registry | unit: categories |
