# Phase 25: metric layer

`modules/analytics/domain/metrics.ts` is the only definition; screens, files, reports and studies all read it.
Each metric has id, version, name, unit, type, filter, allowed splits, definition and limitations.

| Type | Value |
|---|---|
| count | rows matching |
| ratio | matching numerator over matching denominator, with a 95% Wilson interval |
| median, sum | of one column |
| share | sum of quantity over sum of quantity_of |
| per | one total over another, same window |

35 metrics: case (cases_opened, verified_resolutions, verified and evidenced resolution, reopen, repeat contact, first
response, resolution time, SLA breach); action (requested, success, unknown, automated share); AI (attempts, failure,
latency, cost, rejection, agent handoff, cost per verified resolution); workflow (success, duration, step duration);
approval (delay, refused); evaluation (pass rate, failed runs); workload (open per handler, unassigned per queue,
reassignments); policy refusal, sync failure, messages, quarantine, continuity review.

No data is shown as no data, never zero. Splits are only those listed. There is no free-form query.
