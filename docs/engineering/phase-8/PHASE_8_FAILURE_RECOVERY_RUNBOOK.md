# Failure recovery

Status: written by the development agent for this phase; not independently reviewed.

| Failure | What happens | Action | Tested |
|---|---|---|---|
| Ingest process or database fails mid-request | nothing stored or everything stored; sender retries | none | yes (failed publish) |
| Response lost after commit | retry answers 200 duplicate | none | yes |
| Relay killed mid-handler | no effect; retried after lease | restart relay | yes |
| Handler slower than lease | row stays locked; not run twice | raise lease | yes |
| Database restart | pending work delivered afterwards | restart pools | yes |
| Parked deliveries | wait | fix cause; redrive (retry policy) | yes |
| Tenant suspended | work waits | none | yes |
| Database lost and restored from backup | events after the backup are gone, and senders will not resend acknowledged ones | no backup design exists (Phase 27) | no |
| Disk full | writes fail, senders get 503 | free space | no |
| Migration run fails or is interrupted | that file rolls back or stays unrecorded; the lock row may remain | fix, delete the row in `mr_meta.lock`, run again | partly |
| Wrong content erased | cannot be recovered from the database | backups only | |

Never edit `app.event` or a receipt to get past a failure.
