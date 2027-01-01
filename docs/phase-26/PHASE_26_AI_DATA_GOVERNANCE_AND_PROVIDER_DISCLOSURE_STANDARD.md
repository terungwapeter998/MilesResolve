# Phase 26: AI data and provider disclosure

Phase 12 stays the authority for calling models. Before each attempt is recorded, and so before anything is sent:

1. If the linked customer restricts AI processing: refused, `processing_restricted`.
2. If the workspace requires approved suppliers: the model's provider must be named in an approved, unexpired supplier
   entry, and where regions are restricted, that entry's regions must all be allowed. Else `provider_not_approved`.

A fallback provider is checked again.

Not covered: evaluation and embedding calls that record no attempt; data already sent; what a provider keeps or trains on,
which is only what the supplier entry says; new redaction or minimisation of prompts. Model output is never a legal decision.
