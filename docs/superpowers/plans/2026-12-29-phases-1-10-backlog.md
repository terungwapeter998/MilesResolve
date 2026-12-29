# Phases 1 to 10: what is left

Written 2026-12-29 from the phase reports, checked against the code where a report looked out of date. Owner instruction:
build everything in Phases 1 to 10. This list is the implementing agent's reading of that; it has not been reviewed.

Each item is built test first, with its suite run and a commit of its own. Status is updated here.

## To build

| # | Phase | Item | Source | Status |
|---|---|---|---|---|
| 1 | 6 | Record sign-ins, refusals, ended sessions and refresh-token replay | phase-6 report R13 | next |
| 2 | 6 | Operator tool for privileged grants; record their lifecycle; report unreviewed break-glass grants | R13, gate 9 | |
| 3 | 6 | Service credentials with rotation and revocation | section O | |
| 4 | 5 | Tenant export and termination | IMP5-12 | |
| 5 | 9 | Console route to revoke an identity source; duplicate scan over existing records | console work report, risk register | |
| 6 | 10 | Human correction of interpretations | G20 | |
| 7 | 10 | Interpretation metrics and alert rules | G24 | |
| 8 | 10 | Conversations: group a sender's messages into threads | G12 | |
| 9 | 10 | Conversation summaries with evidence (stand-in provider only) | G13 | |
| 10 | 10 | Injection, adversarial and privacy scenarios up to the mandate's list | G16, G22, G23 | |
| 11 | 10 | Process and database failure drills | G26 | |
| 12 | 9, 10 | Local performance measurements | P9 G25, P10 G25 | |
| 13 | 4 | Generate the SBOM in CI; validate configuration at start-up | phase-4 report | |
| 14 | 10 | Requirement-by-requirement traceability matrix | G28 | |

## Phase 11 (added by the owner 2026-12-29)

Built first, since slice 1 is waiting for its console.

| # | Item | Limit without outside input | Status |
|---|---|---|---|
| 15 | Console routes and screens for knowledge: sources, documents, versions, publish, reject, withdraw, purge, search, review queue | none | done; not tried in a real browser |
| 16 | Phase 11 slice 1 report | none | done |
| 17 | Ingest HTML and Office (DOCX) text | plain text extraction only; layout and images are lost | done |
| 18 | Ingest PDF | needs a parser dependency; chosen and recorded before it is added | done (ADR-P11-01); text only, no scanned pages |
| 19 | Classification taxonomy for knowledge | a default set until the owner gives theirs | done |
| 20 | Conflict detection between published passages | simple rules; judging meaning needs a real model | done: figures with units only, at search time |
| 21 | Synchronisation from a folder of documents | no third-party connector: none is chosen | after item 3: the tool needs a service credential |
| 22 | Cited answers generated from retrieved passages | stand-in provider only | Done 2026-12-29: `cited_reply` task. Word-overlap retrieval; citations are checked to be passages that were given, not that the reply follows from them. No real model tried. |
| 23 | Meaning-based (vector) search and reranking | blocked: needs a provider key and the `pgvector` extension | |

## Choices made to avoid waiting

- A conversation is the messages of one connection from one asserted sender with no gap over 72 hours. Change it if the
  product means something else.
- Invitation acceptance is not on the list: how a person proves they were invited is a security decision for the owner.

## Cannot be done from this repository

| Item | Needs |
|---|---|
| Model quality, calibration, language and topic gates (P10 G08, G10, G21) | target languages, evaluation data, provider key |
| Independent review (all phases) | people other than the author |
| Linux, hosted CI, containers, provenance and signing | a push to GitHub and a registry |
| Approved retention periods, invitation design, repository protection | the owner |
| Probabilistic customer matching | real data to measure it |

Phases 1 to 3 produced documents. Their functional requirements are delivered by later phases, many of them after Phase 10.
