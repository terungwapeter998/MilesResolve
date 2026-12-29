# Test strategy

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Unit: `modules/customer/test/rules.test.ts`, `modules/interaction/test/sender.test.ts`. Database: `security/tests/rls/run_customer_tests.py` with `customer_check.mjs` (real roles, signed tokens, real intake and worker), and the earlier suites.
Mapped to the mandate's adversarial list: shared name, address and phone; spoofed claims; namespaces; conflicts; concurrency of creation and merge; unauthorised merge and context; cross-tenant match, merge and read; interrupted merge; erasure with history; duplicate delivery of one record.
Not covered: unmerge after later merges, a chain of merges, erasure with legal hold, load, property-based generation, Linux.
