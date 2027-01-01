# Phase 25: decision records

All are "accepted, unverified".

| # | Decision | Reason | Cost |
|---|---|---|---|
| 1 | Rebuild facts from records, not from events | Repeat-safe; late and corrected data is picked up | Re-reads 35 days each pass; no restatement history |
| 2 | Same database, no warehouse | One isolation model; no second copy | Analytical load shares the transaction database |
| 3 | Definitions in code with a digest lock | Review and version control are the approval | Tenants cannot define measures |
| 4 | Facts hold no content or customer identifier | Less to leak and nothing to erase | Some questions cannot be asked |
| 5 | Opt-in per workspace | Measurement is a choice | Nothing before it is turned on, beyond the first backfill |
| 6 | Money in whole integers, per currency and method | No rounding drift, no hidden conversion | No single total |
| 7 | Reports are read in the product, never sent | Sending requires a person's approval (Phase 18) | No e-mail delivery |
| 8 | Report owner's permission checked at each run and download | A schedule must not outlive a permission | A run can be skipped |
| 9 | One running experiment per workspace | No case in two experiments | Experiments queue |
| 10 | Results hidden until planned size or stop | Stops peeking | Patience |
| 11 | Approval by a second person, definition frozen | No choosing the measure afterwards | A typo means re-registering |
| 12 | Difference in differences with a placebo period is the only causal method | Checkable with the data held | No other attribution |
| 13 | Savings are a range from entered, evidenced assumptions | Nothing measures minutes of human work | Only as good as the entry |
| 14 | Platform views through definer functions that check the operator | Row security otherwise hides all workspaces | Functions run with the installing superuser's rights; needs security review |
| 15 | Platform outcome figures need five contributing workspaces | One workspace must not be picked out | Empty on small installations |
| 16 | No per-person ranking | Workload figures would mislead and invite misuse | Managers use the queue screens |
