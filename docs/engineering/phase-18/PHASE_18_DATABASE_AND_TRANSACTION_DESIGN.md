# Database and transactions

Migration `003_verification_gateway`: columns on `app.operation` and `app.operation_endpoint`; tables `operation_evidence`, `operation_callback`, `operation_health`; `ai.execution_adapter`.

Boundaries: (1) request and decision; (2) claim and attempt, committed; (3) the call, outside any transaction; (4) record the answer. A crash after 2 is swept to `unknown`; after 3 and before 4 the same. Lookups follow the same claim, call, record pattern. The event is written in the transaction that changes the state.

Recovery is forward only: disable verification per endpoint or the type globally. Money stays in integer minor units.
