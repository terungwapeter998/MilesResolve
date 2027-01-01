# Load, stress, spike, soak

**Not run. There are no results.**

| Profile | Shape (requests/s) | Question |
|---|---|---|
| baseline | 10 for 2 min | normal latency |
| load | 20 → 50 → 10 | holds at expected load |
| stress | 50, 100, 200, 400, 800 | where errors start |
| spike | 10 → 500 → 10 | recovery |
| soak | 25 for 4 h | leaks and growth |

`node tools/reliability/load.ts <profile> <url> --request signed.json --out result.json`. Without a signed request it measures
refusal only. No signing helper, concurrency test, backlog generator or recovery-load script is provided yet. Regression: compare
two result files by hand; no automated threshold exists.
