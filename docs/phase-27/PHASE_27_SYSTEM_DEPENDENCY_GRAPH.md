# Dependency graph

```
senders/providers -> proxy -> ingest ------------------+
staff browsers ----> proxy -> console --> identity provider
                                  |                     |
                                  +------> PostgreSQL <-+---- ledger --> anchor volume, signing keys
worker --> PostgreSQL ; worker --> AI providers, action receivers, connector APIs, scanner
```

Owner is "operator" for all: no team ownership is recorded in the repository.

| Dependency | Criticality | Failure mode | Timeout | Retry | Fallback | Consistency / recovery | Telemetry | Tenant effect |
|---|---|---|---|---|---|---|---|---|
| PostgreSQL | total | down, slow, full | connect 3 s, statement 10 s, query 12 s | loops resume | none | transactions; restore | db gauges, 5xx | all |
| Identity provider | sign-in | down, cert | token and key timeouts | none | existing sessions, cached keys | — | sign-in errors | new sign-ins |
| AI provider | assisted work | down, slow, 429 | per model | backoff | configured fallback model; people | unknown recorded | `ai.request` | that work waits |
| Action receiver | outbound actions | down, lost reply | transport timeout | definite failures only | pause destination | reconcile unknown | operation gauges | that destination |
| Connector API | sync | down, revoked | transport timeout | backoff | stale data shown | cursor | installation state | that installation |
| Secrets directory | per capability | missing | — | — | capability off | restore copy | security check | varies |
| Ledger process | evidence sealing | stopped | — | loop | capture continues | catches up | ledger gauges | none immediate |
| Scanner | chat files | absent | — | — | files stay closed | — | `attachment.scan_failed` | files only |

**Critical journeys.** J1 a customer message is accepted and stored; J2 it becomes a case an agent sees; J3 an agent signs in and
works it; J4 an approved reply or action is sent once and its outcome known; J5 evidence of it is sealed.
