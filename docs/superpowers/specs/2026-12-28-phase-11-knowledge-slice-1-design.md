# Phase 11, slice 1: governed knowledge and retrieval

## Intent
Staff can register a source, add a text document, have a second person publish it, and retrieve only passages that are
published, in force, from a live source and permitted for the reader and the audience. Each retrieval leaves evidence of
exactly which version was used. This is MRS-GOV-001, MRS-AI-001 and INV-014.

## Not in this slice
PDF, Office, HTML and OCR ingestion; connectors and synchronisation; embeddings, reranking and generated answers;
assertion extraction and conflict detection; a classification taxonomy; a review screen. Each needs an input that does not
exist yet (provider key, languages, sample documents, parser choice) or is a later slice.

## Approaches
1. **PostgreSQL full-text search over passages (chosen).** One store, row security applies to search itself, withdrawal
   takes effect in the same transaction. Lexical only; no paraphrase matching.
2. Vector search with `pgvector`: needs an extension that is not installed and a provider key, and could not be evaluated.
3. A separate search engine: a second copy to keep permissions and withdrawals in step, with no measured need.

## Rules
- A document belongs to one registered source; a source has a named owner (the person who registered it).
- A version's text never changes. A correction is a new version.
- States: `draft` → `published` → `withdrawn`; `draft` → `rejected`. Nothing else.
- Whoever submitted a version cannot publish it. Publishing and withdrawing need a second factor.
- A version is published only if its number is higher than every version of the document ever published.
- The **current** version of a document is the highest-numbered one ever published whose start date has passed. It is served
  only while it is `published`, not past its end, and its source is active. So an expired or withdrawn newest version
  never brings an older one back.
- Audience is `internal` or `customer`. A request for a customer reply sees only `customer`.
- These rules are enforced by the database, including inside search. Readers without write permission cannot see other
  versions at all.
- Passages follow headings and paragraphs; lists and tables are not split. Positions are code points in the stored text.
- Evidence records passage identifiers and digests, the asker, the purpose and a digest of the question, never its words.
- A version can be purged after withdrawal or rejection: its text and passages are destroyed, its record remains.
- Search uses the `simple` configuration: no stemming, because the languages are not decided.

## Shape
`libs/knowledge` (migration), `modules/knowledge` (domain: passages; application: commands and search; api), events
`knowledge.published` and `knowledge.withdrawn`, permissions `knowledge.read`, `knowledge.write`, `knowledge.publish`.
Console routes follow once the parallel console work is merged.

## Proof
Database suite `knowledge` covering each rule above, cross-tenant search, and a mutation of nothing: the suite runs
against real roles, signed tokens and forced row security. Passage splitting has unit tests.
