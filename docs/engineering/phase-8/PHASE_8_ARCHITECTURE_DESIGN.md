# Phase 8 architecture design (ADR-P8-02)

Status: proposed by the development agent under approved ADR-004, ADR-021 and P2-D29.

```
provider -> ingest handler (modules/interaction)
             1 size and type   2 find connection   3 verify signature over raw body and time window
             4 one transaction as mr_ingress under the connection's tenant:
                 receipt (dedup) + event (app.event) + one delivery per subscriber
             5 respond 202 only after commit
relay (libs/events) -> claim as mr_relay (keys only) -> handle as mr_app under that tenant:
                 lock delivery, run handler, mark processed, commit
```

## Decisions
1. **One table is both outbox record and inbox.** `app.event` is immutable; `app.event_delivery` has one row per (consumer, event). A handler's database effect and `processed` commit together, so a database effect happens once per delivery. Effects outside the database are not covered and handlers must not call out.
2. **Claim then process.** The claim commits the attempt count and a lease first, so a handler that kills its process is still counted and is parked at the limit. Processing checks the attempt number, so a superseded worker does nothing.
3. **Roles.** `mr_ingress` writes receipts and the one event type it owns. `mr_relay` sees delivery keys across tenants, no content. `mr_app` consumes under a tenant token. `mr_platform` registers connections and redrives.
4. **The tenant comes from the connection that verified the signature**, never from the request.
5. **Publication rights are in the database**: each event type names its owner module and the only role that may publish it.
6. **Ordering** is opt-in per subscription, per aggregate, in commit order for producers that serialise on the aggregate.
7. **No subscriber, no delivery.** A consumer added later does not receive earlier events.

## Module ownership
| Item | Owner |
|---|---|
| `events.*`, `app.event`, `app.event_delivery`, `app.event_replay`, `libs/events` | platform kernel |
| `app.inbound_connection`, `app.inbound_receipt`, `modules/interaction`, event `interaction.received` | BC-03 |

`modules/interaction` depends only on `libs/`. Other modules consume through `libs/events`; they never read BC-03 tables.

## Processes and operations (added)
Two processes from the one codebase: `apps/ingest` (public) and `apps/worker` (delivery, retention, backlog metrics). This is process separation within the modular monolith, not two services: one repository, one database, one release. Added roles: `mr_maintenance` (erases expired content, cannot read it). Migrations are applied by `tools/db/migrate.py` from `db/manifest.txt`.
