# Integrated campaign plan, Phases 5 to 18

1. `npm run verify` and `npm run verify:py`.
2. Fresh database from `schema_files.py`; then every suite under `security/tests/rls`, one or two per call (the machine is small).
3. End to end: inbound message → customer → interpretation → knowledge → agent suggestion → person asks → policy refusal check → approval (and Phase 16 grant when enforced) → workflow step → send to a simulator → accepted → callback → verified → event.
4. Repeat with: rejection, unknown then reconciled, approval expiry, permission removal, duplicate, timeout, worker kill, compensation.
5. Catalogue scenarios, then load.
