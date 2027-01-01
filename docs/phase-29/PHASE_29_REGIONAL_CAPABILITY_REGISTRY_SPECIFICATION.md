# Region registry (`platform.region`)

States: provisioning → validating → active; active ↔ degraded, maintenance, draining; → disabled → decommissioned (or back to validating).

- Opening needs written evidence and an operator other than the one who registered it.
- Disabled and decommissioned regions serve no assigned workspace.
- Only `active` accepts new assignments.

The registry records id, location and state only. Per-region capability lists, capacity, health and deployment version are not built. The evidence is a statement by an operator, not a measurement.
