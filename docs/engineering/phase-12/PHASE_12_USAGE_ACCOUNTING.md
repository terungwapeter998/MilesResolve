# Phase 12 — Usage

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Each attempt records input and output tokens, calculated cost, reservation, latency, provider request id and whether the usage is an
estimate. Estimates are the worst case, used when the provider may have billed without saying. Evaluation and probe spend is in
`ai.evaluation_spend` with a count of requests whose usage was not reported. Invoices are **not** reconciled against these records.
