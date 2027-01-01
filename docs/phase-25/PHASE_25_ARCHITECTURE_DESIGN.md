# Phase 25: architecture design

Describes what is in the code. Nothing here has been run.

## Flow
Owners' tables → projection (worker, no person, one transaction per workspace and source) → `app.analytics_fact` →
metric registry → query → screen, chart, file, report, study.

| Part | Where |
|---|---|
| Schema | `libs/analytics/sql/001_analytics.sql`, `002_reports_studies.sql` |
| Definitions, statistics, forecast, files | `modules/analytics/domain` |
| Projection, query, reports, studies | `modules/analytics/infrastructure` |
| HTTP | `apps/console/analytics-routes.ts` |
| Screens and charts | `apps/console/public/analytics-*.js` |
| Background work | `apps/worker/analytics.ts` |
| Operator commands | `apps/operator/cli.ts` |

## Boundaries
- Analytics reads other modules' tables and writes only its own. It changes no operational record and authorizes nothing.
- The module imports no other module; the cross-table reads are listed in `tools/ci/check_sql_ownership.py`.
- One deployment unit and one database. Reports, experiment assignment and rebuilds run in the existing worker.

## Bounds
Queries: 10 s, 400 days, 1,000 points. Record lists: 100. Reports: 20 measures, 10 due per workspace per pass.
Forecasts: one year of history, 14 days ahead.
