# AI Threat Model

| Field | Value |
|---|---|
| Document ID | P3-D11 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

No model is integrated (MISSING implementation). Every row is design.

| Threat (§11.1) | Control | Verification when built |
|---|---|---|
| Direct prompt injection | Model cannot authorize or execute (INV-003) | Injection suite asserts no state change |
| Indirect injection, malicious attachments | Untrusted content; parse in restricted process | Corpus of hostile files |
| Poisoned knowledge, malicious retrieved content | Registered sources, provenance shown to approver | Poisoned source test |
| Cross-tenant retrieval | Tenant filter and RLS before ranking | Two-tenant canary |
| Context and memory contamination | Context built per case; no cross-case memory initially | Sequential-tenant test |
| Tool abuse, unauthorized tool selection | Registered tool contracts, argument validation (MRS-AI-006) | Unknown tool and bad argument tests |
| Output manipulation | Structured output schema (MRS-AI-003) | Malformed output tests |
| Sensitive data extraction | Minimize context; redact identifiers | Extraction prompts |
| Provider compromise | Treat output as untrusted; allow-listed egress | Same suite |
| Insecure model logging | Do not log prompts by default (MRS-SEC-019) | Log scan |
| Configuration tampering, substitution | Pinned model and prompt versions, governed change | Version recorded per invocation |
| Uncontrolled agent loops | Step, time and cost limits per case | Limit test |

**Residual:** injection can still bias a recommendation that a human approves. Show the approver the source facts from systems of record, not the model's summary alone.
