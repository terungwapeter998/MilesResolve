# Disaster recovery

## Procedure
1. Declare an incident. 2. Stop intake and workers that still run. 3. Preserve the damaged database and anchors. 4. Choose the
restore point and record why. 5. Provision a host. 6. Restore `deploy/secrets/` from its separate copy. 7. Verify checksums.
8. `restore.sh` (decrypts, restores, migrates, places the hold). 9. Start database, worker and ledger; console unexposed, intake
off. 10. Verify the ledger against anchors. 11. Replay the lifecycle journal. 12. Redo erasures, holds, restrictions and consent
withdrawals. 13. Re-apply access revocations made since the restore point. 14. Reconcile actions with receivers; record
outcomes. 15. Check connector cursors and webhooks. 16. Smoke test. 17. Release the hold with a note. 18. Open intake and
console. 19. Record the exercise, times and data lost; review.

## Scenarios
| # | Scenario | Covered by |
|---|---|---|
| 1 | Database corruption | restore |
| 2 | Accidental deletion | restore to scratch, copy back by hand |
| 3 | Bad migration | restore or forward fix |
| 4 | Host loss | full procedure |
| 5 | Region loss | only with off-region copies (not set up) |
| 6 | Volume loss | restore |
| 7 | Ransomware | only with offline copies (not set up) |
| 8 | Secret loss | separate copy of secrets |
| 9 | Signing key loss | new key; old checkpoints still verify with the public key |
| 10 | Identity provider loss | restore its dump |
| 11 | Provider loss | degrade, no recovery needed |
| 12 | Anchor loss | restore copy; note reduced assurance |
| 13 | Credential compromise | rotate, then review |
| 14 | Faulty release | roll back image |
| 15 | Partial data corruption in one workspace | no tool; manual from a scratch restore |
