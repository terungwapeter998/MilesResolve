# Phase 11, slice 1: report

Written 2026-12-29 by the implementing agent. Not independently reviewed, and not certification.

## Disposition
Slice 1 (governed text knowledge with lexical search, and its console) is implemented and passes its tests on the
development machine. **Phase 11 is not complete.** No gate has been independently assessed.

## What was built
The design is `docs/superpowers/specs/2026-12-28-phase-11-knowledge-slice-1-design.md`.
- `libs/knowledge`: sources, documents, versions, passages with full-text search, retrieval evidence; the publication rules
  are enforced by the database.
- `modules/knowledge`: passage splitting, reading HTML and DOCX text, commands, the library list and search.
- Events `knowledge.published` and `knowledge.withdrawn`; permissions `knowledge.read`, `knowledge.write`, `knowledge.publish`.
- Console routes and screens. An uploaded file is read into text and is not kept.

## Verification on this machine
| Check | Result |
|---|---|
| `knowledge` database suite | 15 cases, 0 failed |
| `console` database suite, including every route refused without permission | 43 cases, 0 failed |
| Type check, unit and architecture tests | pass |
| Console screens | run against a stand-in page only; **not tried in a browser** |

All other database suites passed after the knowledge migration was merged, once `identity` was updated to list the new
permissions, roles and policies. They were not all rerun after the console routes.

Not run: hosted CI, Linux, containers, performance.

## Known limits
- Search is lexical, without stemming: a paraphrase or another form of a word is not found.
- A stylesheet can hide text in a web page that is still extracted. A reviewer must read the extracted text before publishing.
- Word headers, footers, footnotes and text in images are not read.
- The library list returns the 200 newest documents, without paging.

## Still open
PDF ingestion (a new runtime dependency, which needs an owner decision on licences first), folder
synchronisation, cited answers, and meaning-based search (provider key and `pgvector`). Classification and simple figure
conflict detection were added after this slice.
