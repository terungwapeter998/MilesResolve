# Phase 13 — Risks and exceptions

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| ID | Risk | Severity | Treatment |
|---|---|---|---|
| R1 | Code never run | High | Test before any use |
| R2 | No independent review | High | Needed for G43 |
| R3 | Compromised worker can act as any member | High | Service identities (Phase 6) |
| R4 | Draft wording steered by hostile text | Medium | Human review |
| R5 | No real-model evaluation | High | Provider keys, representative data |
| R6 | One operator publishes and activates definitions | Medium | Two-person step, not built |
| R7 | Run records never purged | Medium | Retention decision (owner) |
| R8 | Data dictionary not regenerated | Low | Generate at testing; CI fails until then |
| R9 | Refused admissions open no handoff | Low | Visible on the task |
| R10 | Interrupted runs publish no event | Low | Add when something subscribes |
| R11 | Roadmap dependency on Phase 14 skipped | Medium | Owner instructed the build |

No exception has been accepted by anyone.
