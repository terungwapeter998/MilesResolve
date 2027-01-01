# AI providers

Adapters exist for OpenAI, Anthropic and Gemini. Processing region, retention, training use, subprocessors and contract terms have **not** been verified for any of them in this work.

`ai.model.region` is operator-declared. The adapters are not shown to call a region-specific endpoint, so a declared region may not be where processing happens. Before selling a residency profile: obtain the provider's written commitment, confirm the adapter uses the matching endpoint, and record it.

A model with no declared region is refused for a restricted workspace; there is no fallback outside the list.
