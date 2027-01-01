# Incident response

`detected → triaged → mitigating → recovered → verified → closed`, held in `platform.ops_incident`; notes by kind in
`ops_incident_entry`; every change names an authenticated operator and is sealed into the ledger.

Open with `incident-open`, keep a timeline, state customer impact, decide whether personal data is involved (if so, also record
it in Governance, where notification dates are set), communicate, recover, then **verify** before closing. A critical or high
incident cannot close without a root cause, a data integrity assessment, a review and no open actions.

The database does not enforce the order of states before close. Alerts do not open incidents automatically.
