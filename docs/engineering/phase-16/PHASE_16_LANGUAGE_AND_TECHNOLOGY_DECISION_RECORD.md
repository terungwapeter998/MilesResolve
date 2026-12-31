# Language and technology

Retained: TypeScript on Node 24 and PostgreSQL 16. No new runtime, dependency or service.

| Alternative | Why not |
| --- | --- |
| External policy engine | A second place for authority, and a network call on every check |
| Relationship database | The only relationships needed are membership, requester and delegation |
| Signed capability tokens | See the architecture record |

Model used: roles (existing), a few attributes (risk floor, amount, principal kind, second factor), and relationships (requester, approver, delegator).
