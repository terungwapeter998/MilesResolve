# Usage event contract

Table `app.usage_event`, written only by `commercial.record_usage` and `commercial.correct_usage`.

| Field | Rule |
|---|---|
| meter, meter_version | string, 1 |
| quantity | non-zero integer; negative only as a correction |
| source | proving row id, or `task:message`, or `correction:<id>` |
| occurred_at | time of the fact (AI tasks: when asked) |
| corrects, reason, actor | set on corrections only |

Update and delete are refused. A change of meaning needs a new meter version.
