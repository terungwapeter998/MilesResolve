# Risk Acceptance and Reviewer Designation

| Field | Value |
|---|---|
| Recorded | 2026-12-20, by the AI engineering agent (Claude) |
| Decided by | Project Owner |
| Evidence | Owner's written statement: "yes, I accept the risk until the pilot, independent review is me the human engineer and my team" |

## P2-RISK-03: accepted until the pilot

- **Risk:** a sole person with infrastructure access can bypass application controls, and nobody can check them (19, Q18).
- **Acceptance ends:** when the pilot begins, meaning the first real customer data or real customer money.
- **Before then:** add a second trusted person with separated access, or record a new decision.
- **Not covered:** P2-RISK-02 (one database as a single failure domain) has not been accepted.

## Independent review (P1-DEC-03, P2-DEC-02, OD-10)

The reviewers are the Project Owner and the owner's team. Team members are not yet named. Naming reviewers does not pass the review: see `docs/reviews/independent-review.md`.
