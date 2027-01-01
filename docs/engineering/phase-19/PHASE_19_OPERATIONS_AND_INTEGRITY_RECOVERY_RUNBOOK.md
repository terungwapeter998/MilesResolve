# Runbook

**Integrity failure:** stop nothing that would destroy state; copy the database, anchors and public keys; read `ledger.verification.findings`; find who could write; compare with an older backup; record a case. Never recompute hashes, delete findings or remove anchors.

**Not sealing:** check the ledger process and its logs.
**Not signing:** check the key directory and `active`.
**Cases:** investigate, propose, have another person approve. Fix business data through its own screen.
**Hold requested:** place it first, then ask questions.
