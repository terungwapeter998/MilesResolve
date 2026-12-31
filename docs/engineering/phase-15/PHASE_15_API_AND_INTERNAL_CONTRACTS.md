# Phase 15 — Contracts

## Console API

| Method and path | Permission |
| --- | --- |
| `GET /api/policies`, `GET /api/policies/{key}/{v}` | `decision_policy.read` |
| `POST /api/policies`, `POST /api/policies/{key}/{v}` (`document`) | `.author` |
| `POST …/validate`, `/test`, `/submit` | `.author` |
| `POST …/return` | `.author` or `.approve` |
| `POST …/approve` | `.approve`, second factor |
| `POST …/publish` (`effectiveFrom`, `effectiveTo`), `/suspend`, `/resume`, `/retire` | `.publish`, second factor |
| `POST …/simulate` | `.read` |
| `GET …/impact` | `.read` and `decision.read` |
| `GET …/coverage` | `.read` |
| `POST /api/decisions` | `decision.evaluate` |
| `GET /api/decisions`, `…/{id}/replay` | `decision.read` |
| `GET /api/decisions/{id}` | `decision.read`, or a short view of one's own |

Changes of state need a reason of at least 20 characters (except validate, test and submit).

The console's Policies and Decisions screens use these routes. Operator commands for platform policies:
`platform-policies`, `platform-policy-draft`, `platform-policy <key> <version> approve|publish|suspend|resume|retire`.

## Decision request

`{ idempotencyKey, decisionType, subject: {type, id}, context, facts, receiptId?, correlationId?, causationId? }`

## Decision result

`{ id, outcome, reasons, conditions, missing, conflicts, policies: [{owner, key, version, outcome}], engineVersion,
evaluatedAt, replayed, authorizes: false }`

The stored record adds the tenant, subject, facts, trace with matched rules, hashes and environment.

## Errors

| Case | Signal |
| --- | --- |
| Malformed request or fact | 400 (route) or 409 (`23514`) |
| Not permitted | 403 (`42501`) |
| Wrong state, reused idempotency key | 409 (`55000`) |
| Unknown policy or decision, including another tenant's | 404 |
| No policy, suspended, conflicting, invalid | a decision with that outcome |
| Store or dependency failure | request error; no record, never a rejection |

The API is not separately versioned, like the rest of the console API.
