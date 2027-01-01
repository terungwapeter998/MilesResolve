# Phase 26: encryption and secrets

Phase 26 adds no cryptography and stores no secrets. Existing key handling and secret files are unchanged.

| Check | Where | Fails when |
|---|---|---|
| Secret files | operator `security-check`, worker | missing or empty; warns if every account can read it |
| Secrets given as values | both | a password, key or token is in an environment variable |
| Database connection | both | unencrypted to a remote host; warns for this host or a private service name |
| Password storage | both | not `scram-sha-256` |
| Plain `http://` addresses | both | any non-local one |
| Backup file | `security-check <file>` | a plain dump or gzip. **`deploy/backup.sh` writes plain dumps, so this fails today** |
| Secrets typed into governance text | on saving | text with a common credential shape is refused |

The operator command records names and outcomes, never values, in the evidence ledger. The worker publishes
`mr_security_check_failing` with an alert.

**Not checked:** volume encryption, key rotation, how the host stores files, file permissions on Windows. The text detector
catches common shapes only. Downloaded access packages and the lifecycle journal are not encrypted by the platform.
