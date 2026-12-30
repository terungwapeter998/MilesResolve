# Phase 12 — Pricing and cost

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Prices are US dollar millionths per million tokens, entered by an operator. Cost is `ceil((in*pin + out*pout)/1e6)` in integers.
A changed price needs a new pricing version; each attempt stores the version and unit prices used. No cached-token, batch or
tiered pricing, and no second currency. Entered prices are not checked against a provider.
