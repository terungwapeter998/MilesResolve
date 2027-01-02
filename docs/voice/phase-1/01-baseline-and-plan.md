# MR-VCE Phase 1: baseline and plan (Stages 1 and 2)

## Baseline
- Evidence: the MR-VCE-P0 assessment (kept outside this public repository). Its findings are the starting point.
- Code: branch `phase-11-knowledge` at `a4faa8b`, plus uncommitted Phase 30 fixes. Nothing of Phase 30 since its last test run has been tested.
- Test baseline: partial. 8 of 18 database suites passed during Phase 0; unit tests last passed 447/0 before later edits; type checking passes now.
- P0 said two contact-consent defects had to be fixed before anything dials (register 082, 083). Both are fixed in code, not yet tested.

## Stop conditions (mandate section 24)
None applies to the foundation. Authorities are identified; the voice tables compete with none of them.
Open owner decisions (carrier and countries, unapproved speech, caller verification, recording) are not assumed:
no carrier is integrated, nothing AI writes is spoken without approval, no caller can reach "verified", recording cannot be switched on.

## What voice reuses, and how
| Need | Existing authority |
|---|---|
| tenant | signed tenant token, forced row security |
| permission | `app.require`; new codes `voice.read`, `voice.operate` |
| workspace settings, two-person publishing, rollback | configuration platform, new kind `voice_policy` |
| withdrawal and restriction | `app.contact_withdrawn` (channel `voice` added), `app.processing_restricted` |
| business actions | `app.operation` through the existing request function; voice only records the correlation |
| conversation, customer | `app.conversation`, customer record; referenced by id |
| evidence | `ledger.capture` with new producers |
| usage | `commercial.record_usage`, new meter `voice_sessions` |
| events | `app.event`, new type `voice.session_changed` |

## New (module `voice`, migration `libs/voice/sql/001_voice.sql`)
Platform: provider registry, language capability history, per-workspace enablement (off until an operator turns it on).
Workspace: session, provider event inbox, turn metadata, language decision, handover, operation correlation, campaign identity.

## Order
1. Migration: lifecycle, admission, provider events, contact gate, evidence, erasure and retention.
2. Module: lifecycle, language decision, provider contracts and routing, store.
3. Wiring: configuration kind, permissions, operator commands, worker sweep, inventory, ownership, manifest, CI.
4. Tests, then run them and the existing regression.
5. Independent audit, corrections, certification.
