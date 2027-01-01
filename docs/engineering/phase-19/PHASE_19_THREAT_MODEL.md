# Threats

| Threat | Control | Residual |
| --- | --- | --- |
| Edit, delete or reorder records | grants, triggers, chain | superuser, caught by verification |
| Rewrite chain | signed anchors | since last checkpoint; key holder |
| Forged producer | no application write path | whoever can write a source table writes its evidence |
| Cross-tenant read | forced RLS | maintenance login reads all |
| Disable capture | producer changes are operator or owner only | gaps found for actions only |
| Suppress verification | alert when the process is silent | operator can silence both |
| Export tampering | digests, signature | omissions |
| Export theft | permission, second factor, purpose, record | a permitted insider |
| Hold or retention abuse | permission, records | one `evidence.govern` holder can set retention and erase |
| Backup tampering | anchors outside the dump | anchors on the same host |
| Malicious payload | only named columns, size limit, shown as text | |
| AI-fabricated evidence | authority label, no write path | |
| Supply chain | no new dependency | |
