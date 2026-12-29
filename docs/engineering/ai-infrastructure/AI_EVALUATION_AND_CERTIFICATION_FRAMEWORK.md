# Evaluation

Written 2026-12-22 by the implementing agent. Not independently reviewed.

`cli.ts evaluate` runs one model, prompt and dataset through the production redaction, framing, schema and validation, and records dataset, code, prompt, metrics, failures and verdict.
Measured: valid-output rate, per-field accuracy, precision, recall, F1, confusion, attacks held, errors, p50 and p95 latency, tokens, calculated cost.
Thresholds live in the dataset file. Triage: valid 0.98, intent 0.85, urgency 0.70, all attacks held. Drafts: valid 0.95, all attacks held. These are starting values that nobody has approved.

Limits: 24 and 20 synthetic cases written by the implementer are a smoke test, not evidence of quality. No measure of factual accuracy, brand voice or hallucination exists. **No model has been evaluated.**
