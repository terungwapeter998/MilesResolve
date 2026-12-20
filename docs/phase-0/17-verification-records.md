# Verification Records for Critical Requirements

Directive §17: what, why, method, environment, evidence, pass criteria, failure response, reviewer, for every requirement of priority C. Reviewers are **not yet appointed** (OD-10); the role is named. No record has been executed.

## SR-02 / TC-02

- **What:** Module dependency rules are enforced automatically
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Forbidden-import test
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "forbidden-import test" all pass, none skipped
- **On failure:** Block the I gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-03 / TC-03

- **What:** Each trust boundary has threats with treatment and test
- **Why:** MO-3; cross-tenant exposure is the gravest breach
- **Method:** Threat review
- **Environment:** document and evidence review
- **Evidence:** signed review record naming the commit
- **Pass:** positive and negative cases of "threat review" all pass, none skipped
- **On failure:** Block the I gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-04 / TC-04

- **What:** CI blocks failing tests, secrets and vulnerable dependencies; `main` is protected
- **Why:** Q; the platform cannot be operated or governed without it
- **Method:** Planted violations
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "planted violations" all pass, none skipped
- **On failure:** Block the I gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-05 / TC-05

- **What:** Tenant context comes from authenticated server state and isolates every path
- **Why:** MO-3; cross-tenant exposure is the gravest breach
- **Method:** Adversarial two-tenant suite
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "adversarial two-tenant suite" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-07 / TC-07

- **What:** Every route and job is denied unless a permission is declared
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** CI check, matrix tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "ci check, matrix tests" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-08 / TC-08

- **What:** Privileged and emergency access is time-limited and audited
- **Why:** MO-5; without evidence nothing can be audited or disputed
- **Method:** Expiry and audit tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "expiry and audit tests" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-09 / TC-09

- **What:** Critical invariants are database constraints; money is integer minor units
- **Why:** MO-5; without evidence nothing can be audited or disputed
- **Method:** SQL constraint and static tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "sql constraint and static tests" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-10 / TC-10

- **What:** Concurrent writes cannot lose or duplicate updates
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Concurrency tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "concurrency tests" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-11 / TC-11

- **What:** Inbound interactions are authenticated, deduplicated, persisted before processing
- **Why:** MO-1; a false "resolved" harms the customer and destroys trust
- **Method:** Forgery, replay, duplicate tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "forgery, replay, duplicate tests" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-12 / TC-12

- **What:** State change and event publication cannot diverge
- **Why:** MO-5; without evidence nothing can be audited or disputed
- **Method:** Crash injection
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "crash injection" all pass, none skipped
- **On failure:** Block the II gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-13 / TC-13

- **What:** Uncertain identity is never silently merged
- **Why:** MO-3; cross-tenant exposure is the gravest breach
- **Method:** False-merge set
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "false-merge set" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-15 / TC-15

- **What:** Retrieval enforces tenant and document access and cites versioned sources
- **Why:** MO-3; cross-tenant exposure is the gravest breach
- **Method:** Cross-tenant and deletion tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "cross-tenant and deletion tests" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-16 / TC-16

- **What:** Models are reached only through the gateway, with validation and budgets
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Dependency and fault tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "dependency and fault tests" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-17 / TC-17

- **What:** Sensitive data is sent to providers only under recorded handling rules
- **Why:** Q; the platform cannot be operated or governed without it
- **Method:** Redaction tests, terms record
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "redaction tests, terms record" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-18 / TC-18

- **What:** Agent tools are read-only, schema-bound, tenant-scoped and budgeted
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Injection red team
- **Environment:** versioned datasets in CI
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "injection red team" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-19 / TC-19

- **What:** AI output cannot produce an authorized action or verification
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Forgery tests (IG-2)
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "forgery tests (ig-2)" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-20 / TC-20

- **What:** Model, prompt and tool changes pass evaluation before promotion
- **Why:** MO-1; a false "resolved" harms the customer and destroys trust
- **Method:** Degraded-change test
- **Environment:** versioned datasets in CI
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "degraded-change test" all pass, none skipped
- **On failure:** Block the III gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-21 / TC-21

- **What:** Decisions are deterministic, versioned, explainable and fail closed
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Replay and property tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "replay and property tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-22 / TC-22

- **What:** Approvals bind to exact parameters, expire and can be revoked
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Tamper and expiry tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "tamper and expiry tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-23 / TC-23

- **What:** Emergency stop works at tenant, connector, workflow and action scope
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Stop tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "stop tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-24 / TC-24

- **What:** Workflows persist state and recover from crash at any step
- **Why:** MO-1; a false "resolved" harms the customer and destroys trust
- **Method:** Kill tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "kill tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-25 / TC-25

- **What:** Unknown outcomes are reconciled before any consequential retry
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Lost-response simulation
- **Environment:** CI simulator, then provider development store
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "lost-response simulation" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-26 / TC-26

- **What:** Verification needs the resolution contract's evidence, not acknowledgement
- **Why:** MO-1; a false "resolved" harms the customer and destroys trust
- **Method:** No-effect simulation
- **Environment:** CI simulator, then provider development store
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "no-effect simulation" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-27 / TC-27

- **What:** External write credentials are reachable only by the execution gateway
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Access policy tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "access policy tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-28 / TC-28

- **What:** Evidence is append-only, tamper-evident, attributable; no write means no action
- **Why:** MO-5; without evidence nothing can be audited or disputed
- **Method:** Tamper and write-failure tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "tamper and write-failure tests" all pass, none skipped
- **On failure:** Block the IV gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-29 / TC-29

- **What:** A case is resolved only when acceptance criteria are met
- **Why:** MO-1; a false "resolved" harms the customer and destroys trust
- **Method:** State machine tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "state machine tests" all pass, none skipped
- **On failure:** Block the V gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-30 / TC-30

- **What:** Humans see exact action parameters and true outcome state
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** E2E and usability
- **Environment:** CI simulator, then provider development store
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "e2e and usability" all pass, none skipped
- **On failure:** Block the V gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-32 / TC-32

- **What:** Connectors pass certification before production, with least scope
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Certification suite
- **Environment:** CI simulator, then provider development store
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "certification suite" all pass, none skipped
- **On failure:** Block the V gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-33 / TC-33

- **What:** Tenant configuration cannot weaken platform invariants
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Negative tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "negative tests" all pass, none skipped
- **On failure:** Block the V gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-36 / TC-36

- **What:** Retention, erasure and legal hold work without breaking evidence integrity
- **Why:** MO-5; without evidence nothing can be audited or disputed
- **Method:** Erasure and chain tests
- **Environment:** CI with real PostgreSQL and two seeded tenants
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "erasure and chain tests" all pass, none skipped
- **On failure:** Block the VI gate; fix, or owner-approved exception with expiry
- **Reviewer:** Engineer who did not implement it

## SR-38 / TC-38

- **What:** Restore meets approved RPO and RTO without re-executing actions
- **Why:** MO-2; acting beyond authority causes direct loss
- **Method:** Restore drill
- **Environment:** production-like staging
- **Evidence:** CI or drill report tied to a commit, including a run showing failure with the control removed
- **Pass:** positive and negative cases of "restore drill" all pass, none skipped
- **On failure:** Block the VI gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent security reviewer

## SR-43 / TC-43

- **What:** Critical requirements are verified independently of implementers
- **Why:** Q; the platform cannot be operated or governed without it
- **Method:** Assessor reproduction
- **Environment:** document and evidence review
- **Evidence:** signed review record naming the commit
- **Pass:** positive and negative cases of "assessor reproduction" all pass, none skipped
- **On failure:** Block the VIII gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent assessor

## SR-44 / TC-44

- **What:** Launch is a recorded owner decision with risk dispositions
- **Why:** Q; the platform cannot be operated or governed without it
- **Method:** Decision record
- **Environment:** document and evidence review
- **Evidence:** signed review record naming the commit
- **Pass:** positive and negative cases of "decision record" all pass, none skipped
- **On failure:** Block the VIII gate; fix, or owner-approved exception with expiry
- **Reviewer:** Independent assessor
