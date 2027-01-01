# Independent assessment

**Not done.** The author of the code wrote these documents; no board or auditor reviewed it.

Where a reviewer should start: the capture trigger's effect on every write path; the SQL/TypeScript encoding; `mr_maintenance`'s wider read; restore behaviour.

Open disagreement: triggers give unforgeable, gapless capture but couple the database schema to the ledger and can stop business writes. Events would decouple at the price of loss and producer trust. Triggers were chosen.
