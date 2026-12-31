# Dataset architecture

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

A dataset carries name, capability, description, purpose, split, data classification, provenance, collection method, sampling,
limitations, usage restrictions, retention days and owner. Splits: development, validation, held_out, adversarial.
Training and prompt-development data belong to `development`.

Registration: `eval-admin register file.json` creates the dataset (once) and a new draft version.
Classifications allowed: synthetic, public, redacted_production. Cases of the last two are refused when they contain an email,
phone or card pattern (`findSensitive`); that check is a net, not proof of redaction.

Shipped seeds (development split, never release evidence): `config/seed-identity.dataset.json` (6 cases),
`config/seed-adversarial-triage.dataset.json` (3). `eval-admin convert` turns a Phase 12 dataset into this format with language
`und`. Multilingual, dialect, grounding, agent and held-out datasets have not been written.
