# Phase 26: data inventory and classification

The inventory is `modules/governance/domain/inventory.ts`. It classifies all 223 tables named in
`architecture/data-ownership.json`; a script comparison on 2027-01-01 found none missing and none extra.

| Class | Meaning |
|---|---|
| `personal_content` | words people wrote, who they are, and what is derived from both |
| `personal` | relates to a person, without their words |
| `security` | secrets, sessions, and records of who did what |
| `confidential` | a workspace's rules, configuration and figures |
| `internal` | the platform's reference data |

Rules: a new table must be classified or the test fails; an unclassified name reads as `personal_content`; each table also
states what removes its data, or "none automatic".

Stores outside the database (backups, ledger, providers, connected systems, logs, downloaded files, identity provider) are
listed, not discovered.

Limits: classification is per table, not per column; it does not drive access control; free text may hold personal data in
any table.
