# Phase 23 to Phase 17

Used: `defineWorkflow`, `next`, new `retireWorkflow`, a guard trigger on definitions.
Verified: a published definition starts a run; direct definition of a managed name is refused (C-48); suspension
stops new starts; rollback defines a new version; compiled steps drive `next` down each path (unit).
Not verified: the worker advancing a published run to completion.
