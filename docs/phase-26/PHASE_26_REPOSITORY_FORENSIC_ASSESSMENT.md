# Phase 26: repository forensic assessment

Branch `phase-11-knowledge`, last commit `8235f44`. Phases 19 to 26 are uncommitted. This assessment is by reading code;
nothing was run, and it did not re-verify Phases 0 to 25.

## Controls that already existed

| Area | Found | Phase 26 |
|---|---|---|
| Retention periods | `retention.setting`, operator-set; per-connection content retention; purge jobs | kept as the authority |
| Holds | `app.content_hold` (one message, operator), `ledger.hold` | added workspace and customer holds beside them |
| Erasure | message content (`app.erase_content`), customer records (`app.customer_erasure`), ledger redaction | reused; now refused under a hold |
| Contact preferences | withdrawal of contact checked when a reply is sent (Phase 24) | kept; processing restriction added beside it |
| AI admission | provider and model state, spend limits (Phase 12) | added supplier and restriction checks on each attempt |
| Access | roles, permissions, step-up (Phase 6) | added reviews; granting stays where it was |
| Backups | `deploy/backup.sh`, `restore.sh`; no erasure reconciliation | added journal and replay |

## Missing before this phase
Data inventory and classification; purpose and processing registry; consent records; data-subject request handling; supplier,
transfer and assessment records; incident and breach register; obligation and control mapping with evidence; access review;
protection against a restore bringing back erased data.

## Not established
Whether production encrypts volumes, backups and connections; where providers process data; contract terms with any
supplier; which laws apply to the operator or its tenants. None of these can be read from the repository.
