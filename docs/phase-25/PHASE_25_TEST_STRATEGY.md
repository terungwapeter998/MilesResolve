# Phase 25: test strategy

Written: `apps/test/analytics.test.ts` (lock, registry consistency, no content columns, interval, CSV) and
`apps/test/analytics-studies.test.ts` (statistics, forecast, files).

Order when testing starts:
1. Apply the manifest to a throwaway database.
2. Typecheck; unit tests; permission parity; SQL ownership and architecture checks.
3. Database tests to write: isolation and permission rows of the catalogue; each projection against seeded records with
   known answers; triggers of reports, experiments, assignments; schedule times across clock changes; platform functions.
4. Worker passes end to end; scheduled report; experiment assignment.
5. Screens and charts in a browser; open the spreadsheet and PDF in real applications.
6. Load measurements from the performance report.

No database, contract, browser, concurrency or performance test is written yet.
