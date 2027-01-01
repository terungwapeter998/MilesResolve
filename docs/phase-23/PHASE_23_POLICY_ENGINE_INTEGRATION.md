# Phase 23: policy engine integration

Phase 23 evaluates no policy. It generates a document, checks it with `documentProblems`, and on production
publication calls `createDraft`. Testing, approval and publication then happen in Phase 15.
Generated documents carry boundary tests that pass in `runPolicyTests` (`apps/test/configuration.test.ts`).
Behaviour simulation is Phase 15's, available only after the draft exists.
