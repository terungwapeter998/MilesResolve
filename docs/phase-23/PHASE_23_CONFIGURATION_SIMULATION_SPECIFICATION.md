# Phase 23: simulation

Fidelity: **deterministic local simulation**. Phase 17's `next` walks the compiled steps with stated answers.
Nothing is written, sent or started (C-41). It proves path logic, not production behaviour.
Answers: approval, rejection, timeout, denied or unknown action outcome, declined task, unsettled decision.
Saved tests must pass at submission; a workflow with an action needs at least one.
Not simulated: run deadlines, duplicate or delayed events, cancellation, connectors, Phase 16 rules.
