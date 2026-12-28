# Tenant isolation and authorization

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Every customer table: `tenant_id` in keys and foreign keys, forced row security with the single tenant predicate. The only new cross-tenant rules let retention and operator roles delete expired or erased sender assertions.

| Permission | Second factor | Roles besides tenant_admin |
|---|---|---|
| customer.read | no | support_agent, identity_steward |
| customer.write | no | support_agent, identity_steward |
| customer.read_sensitive, verify, merge | yes | identity_steward |
| customer.erase, administer | yes | none |

With no person (the worker), only evidence, decisions, unverified data, new customers and a trusted source's own identifier can be written.
**Residual:** the database cannot tell the worker from other `mr_app` code without a person, so any such code can act as a registered source within its tenant. Privileged operator access to customer data uses Phase 6 grants; not tested for these permissions.
