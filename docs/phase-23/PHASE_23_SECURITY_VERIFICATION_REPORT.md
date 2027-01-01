# Phase 23: security verification

Verified by test (see the adversarial catalogue): tenant isolation, permissions and second factor, immutability,
approval independence and single use, promotion order, stale publication, injection through documents.

Not done: independent security review, penetration testing, browser testing of the screen, load or abuse testing,
dependency scan (no dependency was added).
The migration's `security-review` status is not reviewed. Known failing control: the architecture test about who
may build a model provider (`apps/eval-admin/cli.ts`, Phase 14). It was not widened.
