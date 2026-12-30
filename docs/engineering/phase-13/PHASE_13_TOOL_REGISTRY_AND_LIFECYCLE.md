# Phase 13 — Tool registry and lifecycle

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Tool | Category | Permission | Plannable |
|---|---|---|---|
| `customer.context.read` v1 | A, read | `customer.read` | yes |
| `knowledge.search` v1 | A, read | `knowledge.read` | yes |
| `reply.propose` v1 | B, internal draft | `ai.use` | no |

Registered in code and frozen. Registration refuses categories C–E, duplicates and inputs named as tenant, principal or
customer ids.

States: active (no row), blocked (`ai.tool_block`, reversible), retired (final), switched off by a workspace
(`agent_policy.disabled_tools`). The switches are read at planning and again before every use.

Not built: validation-pending, degraded and deprecated states. A tool change is a code change, reviewed and released.
