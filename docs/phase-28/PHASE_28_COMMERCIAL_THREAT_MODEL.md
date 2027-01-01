# Threat model

| Threat | Control | Residual |
|---|---|---|
| Client sets price or amount | requests carry only plan or invoice ids | — |
| Client reports usage | no usage input | — |
| Cross-workspace read | row security, own tenant | definer functions must stay tenant-keyed |
| Forged payment notice | signature, then provider query | secret theft |
| Compromised intake | no secrets; can only file notices | storage filling |
| Compromised console role | insert-only requests | can request for its own workspace |
| Compromised worker | — | can confirm payments: highest-value target |
| Compromised operator | second factor, two-person rules, ledger | single-person actions listed in approval document |
| Trial farming | one trial per account | new accounts need an operator, which limits it |
