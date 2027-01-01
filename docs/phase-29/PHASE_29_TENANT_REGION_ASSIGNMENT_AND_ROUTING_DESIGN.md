# Assignment and enforcement

`assign-region` then `assign-approve` (two operators), in `platform.tenant_region`, history kept.

Refused when: this database has no region, the region is not active, the profile is unapproved, the region differs from an earlier one, or the region is elsewhere and the workspace already holds messages, cases or customers here.

Enforcement: `app_verify.verify_active_tenant`, which every row-security policy calls, rejects a workspace assigned to another or a disabled region. No request header or parameter is consulted. Worker sweeps that bypass row security rely on such a workspace having no data here.

Unassigned workspaces are served as before. Tenant routing between cells is not built. The added lookup is on a hot path and its cost is unmeasured.
