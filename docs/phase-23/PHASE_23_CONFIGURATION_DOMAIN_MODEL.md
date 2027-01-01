# Phase 23: domain model

| Entity | Where | Key facts |
|---|---|---|
| Workspace | the tenant | no second workspace concept |
| Definition | `app.config_definition` | kind, fixed name, title; at most 500 per tenant |
| Version | `app.config_version` | content, digest, schema version, state, revision, risk, compiled, editors, note |
| Deployment | `app.config_deployment` | environment, action, version, actor, reason, grant; append-only |
| Approval | Phase 16 tables | referenced by grant id |
| Evidence | Phase 19 ledger | written by producer |
| Dependency | not stored | resolved at validation and publication |

States: `draft`, `submitted`, `withdrawn` (only if never deployed). One draft per definition.
Environments: `testing`, `staging`, `production`; a draft is development. Testing and staging are records of
promotion that no runtime reads. Only production changes behaviour.
