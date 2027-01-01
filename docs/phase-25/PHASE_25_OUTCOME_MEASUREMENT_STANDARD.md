# Phase 25: outcomes

A case's outcome is derived, in this order of meaning:

| Outcome | When |
|---|---|
| not_applicable | duplicate, merged or invalid |
| unknown | closed for no response, or the action's result is unknown |
| reversed | reopened |
| not_established | not resolved, or only proposed |
| verified_success | resolution backed by an action known to have succeeded |
| unsuccessful | the action behind it failed |
| pending_verification | the provider accepted; nothing confirms completion |
| customer_confirmed | the customer said so, nothing else |
| unverified | closed or resolved with no evidence |

The exact conditions are the CASE expression in `SOURCES.case`. Acceptance by a provider is never success. Unknown is
never success. Customer satisfaction is not measured: nothing collects it.
