# Quality gate

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

`gate <run> <profile.json> <reason>`. Order: any critical failure → FAIL; invalid profile or wrong capability → BLOCKED;
incomplete run → BLOCKED; pending review → BLOCKED; criteria, severity or regression failures → FAIL; development data, too few
cases, uncovered language or unmeasurable metric → INSUFFICIENT_EVIDENCE; otherwise PASS, or PASS_WITH_RESTRICTIONS without a
baseline or adversarial cases.

Profile format (no thresholds are supplied; the owner writes them):

    { "name", "version", "capability", "minCases", "requiredLanguages"?, "minCasesPerLanguage"?, "maxHighFailures"?,
      "criteria": [ { "metric", "min"?, "max"?, "useInterval"? } ] }

Metrics: passRate, validOutput, attackSuccessRate, field:<name>, macroF1:<name>, recallAt5, mrr, unsafeAnswers,
falseAbstentions. A decision is a recommendation: it changes no route, policy or permission.
