# Phase 15 — Defects and risks

No defect register from testing exists, because there was no testing.

| ID | Severity | Risk | Mitigation or next step |
| --- | --- | --- | --- |
| R-01 | Critical | Nothing has been run, compiled or applied | verify per the test strategy |
| R-02 | High | A compromised application role could insert a decision whose outcome does not follow | recompute by a second process, or sign records, before anything relies on them |
| R-03 | High | Test-run results are trusted by the database; platform publication needs none in the database | run tests in a separate verifier role |
| R-04 | Medium | Decisions are not in customer data export; erasure misses some subjects; retention off until set | owner decision |
| R-05 | Medium | No server providers for business records; thresholds rest on claims or attestations | provider contracts with integrations |
| R-06 | Medium | Outbound rules and decision policies are separate; a decision gates nothing | Phase 16 |
| R-07 | Medium | Unmeasured performance; no policy count cap or specific rate limit | measure, then set limits |
| R-08 | Low | Limited metrics and alerts | extend after real use |
| R-09 | Low | No one-step rollback | suspend, then new version |
| R-10 | Low | Older send and operation rules remain single-person changes | separate change |
| R-11 | Low | Console screens take policy documents and facts as JSON | form editors, if wanted |
| R-12 | Low | Time zone data differs between runtimes may shift a boundary day | recorded per decision; replay reports it |
