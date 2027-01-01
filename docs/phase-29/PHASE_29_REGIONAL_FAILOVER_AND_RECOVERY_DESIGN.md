# Failover (written, never run)

Streaming standby in a second availability zone of the same region, so data stays inside its residency boundary. Asynchronous: the last moments before a failure can be lost.

`replication.sh` on the primary, `standby.sh` on the other host, `failover.sh --primary-is-stopped` to promote. Promotion places a recovery hold. The operator fences the old primary; nothing automates that, because two hosts without a witness cannot decide safely. Rebuild the old primary from an empty volume.

Loss of the whole region: unavailable until restored from backups, which must be inside the region or explicitly allowed to leave. No RTO or RPO is measured or promised.
