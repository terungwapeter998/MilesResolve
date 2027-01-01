# Threats

| Threat | Control | Residual |
| --- | --- | --- |
| Handover used to take cases | only the named assignee, same transaction, unchanged owner, offered by owner or manager | two colluding agents can move a case without a manager |
| Impersonation by name | unique name, short id shown | a lookalike name still misleads |
| Mention leaking content | mention guard | notification reveals a case reference only |
| XSS | text nodes, same-origin scripts policy | |
| CSRF | bearer token on every call | |
| Idle session kept alive | polling stops after ten idle minutes | the sign-in session still lasts its own limit |
| Surveillance through reviews | two parties only | managers see load per person |
| Prompt injection | model output changes nothing | a person may copy bad text; approval is the check |
| Excessive reading of messages | each read recorded; ten at a time | no alert on volume |
| Bulk misuse | 50, reason, previewed versions | repeatable |
