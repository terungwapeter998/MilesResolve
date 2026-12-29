# Threats

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

| Threat | Control | Residual |
|---|---|---|
| Wrong merge | verified-only matching; person and second factor | a steward can still be wrong; reversal limits |
| Takeover by spoofed mail From | never verified, never associates | shows as a possible match a person might accept |
| Compromised provider or webhook secret | can create records and verified identifiers in **its own** namespace, and, if authoritative, claim verified addresses that match | **High: mark only trusted systems authoritative**; revoke the source; no anomaly alerting |
| Reassigned phone or address | one verified owner; unlink first | no expiry, so stale verification persists |
| Cross-tenant | row security, composite keys | shared signing key (Phase 5) |
| Another in-tenant code path | database permission on writes | reads are not permission-checked by the database |
| AI | no AI; sensitive data withheld from `ai_assist` | names and messages are untrusted input for later phases |
