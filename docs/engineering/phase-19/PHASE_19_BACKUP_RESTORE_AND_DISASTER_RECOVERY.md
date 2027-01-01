# Backup and restore

The database dump holds the ledger. `deploy/backup.sh` also copies the anchors; the signing key is not copied (keep public keys, and the key directory, elsewhere).

After a restore the ledger verifies every chain against the anchors. A restore older than the newest anchor reports `truncated`: true and expected; record it as an incident, keep the anchors, do not edit the chain.

Sealing continues after such a restore and will reuse sequence numbers already anchored, which then report `checkpoint_mismatch`, and the older anchor files are not overwritten. There is no procedure yet for resuming cleanly. **Restore never tested. No RPO or RTO claimed.**
