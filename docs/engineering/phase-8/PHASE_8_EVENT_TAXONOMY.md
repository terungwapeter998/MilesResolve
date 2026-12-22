# Event taxonomy and classification

Status: written by the development agent for this phase; not independently reviewed.

| Category | Meaning | Implemented |
|---|---|---|
| Domain | A fact inside an owning module | none |
| Integration | A fact crossing a system boundary | none |
| Interaction | A recorded contact; not a verified identity or business fact | `interaction.received` v1 |
| Technical | An observation about the platform | log callbacks only, not stored events |
| Command | A request to act. Not an event, never stored in `app.event` | none |
| Notification | A message to a reader, never the record | none |

## Classification matrix
| Property | interaction.received v1 |
|---|---|
| Owner / producer | BC-03 / role `mr_ingress` |
| Permitted consumers | Rows in `events.subscription` (added by migration). None in the product; BC-04, BC-05, BC-08 are the approved future consumers |
| Tenant scope | exactly one |
| Data classification | confidential; references and a digest only, no content |
| Retention | undecided; rows cannot be deleted |
| Delivery | at least once; database effects once |
| Idempotency | receipt unique on tenant, connection, message id; delivery unique on consumer and event |
| Authorization | grants no authority; a consumer acts under its own rules |
| Audit | receipt and event are immutable |
| Schema and versioning | `libs/events/contracts`, frozen; change means a new version |
