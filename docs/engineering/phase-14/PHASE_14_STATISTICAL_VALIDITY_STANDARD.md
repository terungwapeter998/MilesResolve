# Statistical validity

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- Intervals assume independent, identically drawn cases. Hand-written sets are neither; treat intervals as optimistic.
- Figures on fewer than 30 cases are flagged. 30 is a reading aid, not an approved sample size.
- Sample size and power are not computed. The owner sets `minCases` and `minCasesPerLanguage` in a profile, with reasons.
- No resampling or oversampling is done. Class support is always shown.
- Practical significance is the owner's judgement; McNemar p values are reported, not used to excuse a newly failing case.
- Choosing the best of many runs biases the estimate. Confirm a chosen candidate on a held-out version it was not chosen on;
  the system does not track how many runs were tried.
- Not verified: no calculation has been compared with an independent reference.
