# Phase 12 — Capabilities

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Capabilities: text, structured_output, tools. **Declared** on the model; **verified** when a passed evaluation exercised it
(`ai.model_capability`; `ai-admin show`). `tools` is never verified and never used. Eligibility requires structured_output and a
passed evaluation for the task and prompt version. No image, audio or streaming capability exists.
