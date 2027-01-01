# Phase 25: threats

Assets: tenant figures, record ids, costs, experiment arms, exported files. Actors: another tenant, a member without
permission, a permitted person misusing figures, a platform operator, crafted record content.

| Threat | Control | Remaining |
|---|---|---|
| Cross-tenant read | forced row security | definer functions bypass it by design |
| Forged figures | system-only facts and results | database superuser |
| Injection through query | registry metrics and splits, parameters | metric filters are code |
| Markup or formula in names | text rendering, disarmed cells | |
| Permission outliving a schedule | checked at run and download | files already downloaded |
| Singling out a workspace or case | five-workspace rule; no content | differencing; small splits within a tenant |
| Cherry-picking results | frozen definition, second approver, hidden until size | comparisons can be retried freely |
| Estimates read as facts | labels, assumptions listed | readers |
| Resource exhaustion | time, window, size limits | no per-user rate limit |
| Performance surveillance of staff | no per-person split | queue with one member identifies them |
