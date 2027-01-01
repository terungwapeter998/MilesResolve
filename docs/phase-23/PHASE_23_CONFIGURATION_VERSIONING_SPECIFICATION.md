# Phase 23: versioning

- The database numbers versions per definition, at most 500.
- A draft carries `revision`; an update naming an older one is refused (C-50).
- Submission freezes content, note and editors (C-42).
- The digest is SHA-256 of the stored JSON text, computed by the database (C-43).
- A new draft copies an earlier version and records `basedOn`.
- The semantic diff names steps, settings, connections, targets, parameters and tests, ignores positions, and marks
  changes that affect control.
- Archival and deprecation are not implemented.
- Running workflow instances keep the steps they started with.
