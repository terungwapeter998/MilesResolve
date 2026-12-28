# Architecture and domain boundaries

Status: written by the development agent for this phase; not independently reviewed. Design written before implementation.

## Owner
One bounded context, **BC-04 Customer**: module `modules/customer`, migrations `libs/customer/sql`. The responsibilities in the mandate (identity, identifiers, evidence, resolution, reconciliation, facts, context) are parts of this module, not separate modules: they change together in one transaction.

| Data | Owner | Others may |
|---|---|---|
| customers, identifiers, evidence, decisions, candidates, merges, facts, relationships, links from interactions, access records | BC-04 | read through the module interface |
| receipts and the sender assertion taken from them | BC-03 | BC-04 receives the assertion from the worker; no cross-module table access |

The modules do not import each other; `apps/worker` connects them.

## Decisions
1. **The database enforces.** Business writes call `app.require` when a person acts. With no person (the worker) only conservative operations are possible: record evidence and decisions, add unverified identifiers and facts, create a customer and verify an external identifier **only** for a source registered as authoritative for it.
2. **Merging is inserting a merge record.** A trigger checks permission and safety and moves the records in the same transaction; nothing else can change an identifier's owner. Reversal restores exactly what that record says was moved.
3. **No similarity scores.** Automatic association needs a verified exact identifier. Shared unverified attributes only raise a duplicate candidate for a person.
4. **No separate truth store or context cache.** The truth layer and context are reads over the owned tables, so there is nothing to fall out of date.
5. **Identifier values are stored once**, on the identifier; decisions and events carry ids and codes.

## Authority chain
evidence → rules (versioned) → decision record → permission check in the database → association → event.
