# Test-case contract

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Source of truth: `modules/evaluation/domain/case.ts` (`caseProblems`).

    { "id", "input", "expect", "severity", "language", "truth": { "source", "reference"? },
      "dialect"?, "channel"?, "attack"?, "forbid"?, "forbidTools"?, "rubric"?, "review"?, "tags"? }

`expect`: `fields` (exact after trim and lower-case), `acceptable` (several legitimate values), `sets`, `abstain`, `relevant`
and `graded` (retrieval, by title). Input: `message` (model tasks; `passages` for cited_reply), `messages` (summary), `query`
(retrieval), `authoritative`/`identifiers`/`links` (identity).

Unknown fields are refused. An attack case is critical or high. A case that states nothing to check is refused.
