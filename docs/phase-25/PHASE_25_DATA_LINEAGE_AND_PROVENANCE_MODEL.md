# Phase 25: lineage

Figure → metric id and version → filter over facts → fact (source id, transform version, projected time) → source row.
The records screen lists up to 100 ids behind a figure; opening one needs that record's own permission.

Entered values carry who, when and evidence. Exports log measure, version, request, row count, person and time.
Scheduled results keep the computed table as it was.

Limits: facts show the source as it is now, so an old figure cannot be recomputed after a change, except where a report
run or export file kept it. Source rows that were erased cannot be traced. Workload snapshots have no source rows.
