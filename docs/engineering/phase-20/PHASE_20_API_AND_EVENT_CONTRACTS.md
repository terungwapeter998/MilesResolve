# Contracts

The routes in `apps/console/support-routes.ts` are the contract; there is no OpenAPI file, matching the repository. All need a person's tenant token; the database checks permission. Updates to a case carry `version` and answer 409 when stale or refused. Replies carry a `requestKey` for idempotency. No public or versioned external API; rate limiting is the console's.

Event `case.state_changed` v1: caseId, state, priority, assigned (yes or no). No consumer. No schema file in `libs/events/contracts` was added.
