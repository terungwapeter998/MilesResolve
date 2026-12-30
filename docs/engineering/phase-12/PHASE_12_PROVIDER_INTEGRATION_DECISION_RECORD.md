# Phase 12 — Provider integration

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

**Decision:** one hand-written adapter per provider over `fetch`, no vendor SDK; hosts fixed in code; redirects are errors; responses
capped at 1 MB; a closed set of error categories; structured output requested natively and validated again locally.
**Why:** few calls, a small surface to review, no SDK retries hidden underneath (which could bill twice).
**Cost:** we follow wire-format changes ourselves; `ai-admin probe` exists to detect them and **has never been run**.
**Providers:** OpenAI, Anthropic, Gemini. None is compatibility-verified.
