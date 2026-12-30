# Phase 12 — Fallback

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Fallback is the next model in the same route that passed the same eligibility test for this request; the attempt trigger re-checks
it. Only rate limit, overload or an open breaker moves on. A refusal or invalid answer is never sent elsewhere to find a model that
will comply. No fallback to another task, prompt or lower restriction exists.
