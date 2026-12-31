# Grant contract

Bound to: workspace, principal, operation, resource, fingerprint, audience and decision. For actions the fingerprint is the database's digest of the payload that would be sent.

Lives 5 minutes. Used once. One live grant per decision. Revocable by its holder or by `authorization.administer`.

Checked when made and again when used: permission, rule version, rule enabled, second factor, approvals, resource, business decision.
