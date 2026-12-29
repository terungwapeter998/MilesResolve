# Phase 12 existing AI data flow

```mermaid
flowchart LR
  W[webhook or email] --> R[(inbound_receipt)]
  R -- event: interaction.received --> E[consumer ai.enqueue] --> T[(ai_task)]
  C[console: person with ai.use] --> T
  T --> P[worker: prepare]
  R -- mr_content, body only --> P
  K[(published customer passages)] --> P
  Reg[(model, prompt, route, evaluation)] --> P
  Pol[(ai_policy)] --> P
  P -- redact, classify, eligibility --> A[(ai_attempt: reservation)]
  F[provider key file] --> Ad[adapter]
  A --> Ad --> X[external provider]
  X --> V[local validation] --> S[(ai_proposal or interpretation)]
  S --> H[person approves or rejects]
  T & A & S -.-> L[(ai_event ledger)]
```

Trust boundaries: inbound content is untrusted; the provider and everything it returns are untrusted; only the adapter sees a
key; nothing a model returns performs an action.
