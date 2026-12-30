# Phase 12 — Provider compatibility

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| Provider | Adapter tests with stand-in responses | Real request |
|---|---|---|
| OpenAI | yes | **never** |
| Anthropic | yes | **never** |
| Gemini | yes | **never** |

**No compatibility is verified.** With a key: `ai-admin add-model`, then `ai-admin probe <model>` and `ai-admin evaluate`. Gate G37
is BLOCKED on keys and permission to spend.
