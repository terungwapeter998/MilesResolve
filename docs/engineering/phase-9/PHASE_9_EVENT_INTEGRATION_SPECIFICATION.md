# Events

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Consumes `interaction.received` as consumer `customer.resolve` (`apps/worker/consumers.ts`), idempotent through the delivery record and the evidence key.
Publishes, in the same transaction: `customer.resolved` v1 (decision, outcome, customer, receipt) and `customer.link_changed` v1 (customer, change, other customer). No values. Publisher `mr_app`, which this phase allows to publish these two types only. No subscribers yet.
Resolutions that make no change still publish `customer.resolved`. Direct SQL merges publish nothing; use the module functions.
