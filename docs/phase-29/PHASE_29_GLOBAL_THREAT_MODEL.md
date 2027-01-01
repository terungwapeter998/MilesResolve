# Threats

| Threat | Control | Residual |
|---|---|---|
| workspace served in the wrong cell | tenant verification | unassigned workspaces are served anywhere |
| client picks its region or workspace | derived from assignment and key | — |
| stolen API key | digest only, expiry, revocation, rate limit | usable until noticed; no alerting |
| key exceeds its creator | ceiling check, roles | scope not reduced if the creator later loses rights |
| object access across workspaces | row security | — |
| SSRF, rebinding, redirect | transport checks | no network egress rule |
| forged or replayed webhook | HMAC and timestamp | receiver must verify |
| webhook master key leak | file permissions | all signatures forgeable |
| AI outside region | filter and trigger | declared regions may be wrong |
| API process compromise | separate process | holds signing key |
| denial of service | address, client and in-flight limits | address limit behind a proxy sees one address |
| operator abuse | two-person on region actions | one operator can still disable a region |
| backup or connector data leaving a region | none | open |
