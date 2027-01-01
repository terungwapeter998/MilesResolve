# Backups

| Backed up | Not backed up |
|---|---|
| database `mr` and roles; Keycloak database; ledger anchors | `deploy/secrets/`, ledger signing keys, TLS files, images, logs, metrics, lifecycle journal export |

**Frequency**: daily once the timer in `deploy/schedule/` is installed. **Location**: a directory, then rsync to
`MR_BACKUP_COPY_TO`. **Signature**: SSH signature over the checksums with `MR_BACKUP_SIGNING_KEY`. **Encryption**: age per file with `MR_BACKUP_AGE_RECIPIENT`; otherwise an explicit opt-out. **Access**: file mode
077; isolation is the host's. **Immutability**: none. **Integrity**: SHA-256 list, checked before restore; unsigned.
**Inventory**: the directory names plus `recovery-record backup` entries. **Verification**: only a restore drill proves one.
Retention: `MR_BACKUP_KEEP_DAYS`; backups still contain data erased since.
