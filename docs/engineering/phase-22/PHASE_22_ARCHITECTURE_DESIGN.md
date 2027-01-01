# Design

```
console ─► modules/integration (store) ─► PostgreSQL (rules, isolation)
worker  ─► runner: validate, fetch page, apply webhook hint ─► libs/transport ─► provider
intake  ─► provider webhook handler: signature, digest, record id
```

Decisions:
1. Adapters are pure translations; only the runner sends.
2. A manifest is code. The database holds approval of each version.
3. A workspace gives at most one host label, never a URL.
4. Secret files are named `<workspace>/<connector>.<account>.<name>`, so a credential cannot be sent to another destination.
5. A webhook is a hint: the record is then fetched. Order, repeats and payload contents stop mattering.
6. Webhook bodies are not stored.
7. Provider writes stay out until the action gateway has a reviewed adapter for that provider.
8. Credentials and webhook secrets are in separate directories read by different processes.
