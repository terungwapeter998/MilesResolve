# Phase 15 — Security verification

**Method:** the implementer read the code. No security test, scan of the running system or independent review.

## Found by reading and fixed

| Finding | Fix |
| --- | --- |
| A decision saved while its message was being erased could keep the facts | per-message lock and content check on insert and erasure |
| The history table accepted direct inserts from the application role | insert allowed only from the lifecycle trigger |
| `validatePolicy` returned document problems without a permission check | requires `decision_policy.author` |
| Platform predecessor updates carried the earlier operator into operator authentication | the acting operator is written |

## Open

| Severity | Finding |
| --- | --- |
| High | The database does not recompute decisions or test results (R-02, R-03) |
| Medium | No retention or customer-level erasure for decision records (R-04) |
| Medium | No rate limit specific to decisions, no cap on policies per decision type (R-07) |
| Low | Platform policy text is visible to all tenants |

The repository secret scan (`security/tools/scan_secrets.py --worktree`) reported 0 findings on 1,532 files including this
change. Corpus files are synthetic.
