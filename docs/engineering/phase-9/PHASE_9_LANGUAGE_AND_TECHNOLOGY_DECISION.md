# Language and technology decision

Status: written by the development agent for this phase; not independently reviewed.

Keep TypeScript and PostgreSQL. No new dependency, service, database or search engine.

| Need | Met by | Rejected |
|---|---|---|
| Uniqueness and integrity under concurrency | constraints, triggers, row and advisory locks | application checks alone; distributed locks |
| Exact lookup and candidate retrieval | B-tree indexes on tenant, kind, namespace, value | graph database, search engine: no measured need |
| Matching | deterministic rules | probabilistic or ML matching: no data, no ground truth, and INV-013 forbids it creating links |
| Phone normalisation | keep only numbers already in international form | a phone library: add when a provider supplies national formats |
Revisit if candidate retrieval needs similarity search, or measured latency misses an agreed target.
