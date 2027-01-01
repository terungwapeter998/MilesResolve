# A region on AWS (never applied or validated)

This creates real, billed resources. Review `terraform plan` before every apply.

1. Make a state bucket, then `<region>.backend.hcl` with `bucket`, `key`, `region`, `encrypt = true`, `use_lockfile = true`.
2. `terraform init -backend-config=<region>.backend.hcl`, `terraform plan -var region=<region>`, `terraform apply ...`.
3. On host a (Session Manager): clone the repository, create `deploy/secrets/` as in `deploy/README.md`, set
   `MR_DB_BIND=<a's private address>`, start with `compose.yaml` and `compose.ha.yaml`, run `deploy/replication.sh`.
4. On host b: clone, copy `deploy/secrets/`, set `MR_DB_BIND`, run `deploy/standby.sh <a's private address>`.
5. Point DNS at `public_address`. Start the `tls` profile for the proxy.
6. Schedule `deploy/backup.sh` and copy its output to `s3://<backup_bucket>/`.

Failover: stop host a in the console or CLI, run `deploy/failover.sh --primary-is-stopped` on b, then
`terraform apply -var region=<region> -var active=b`.

Not here: DNS records, certificates, monitoring destinations, load balancing, autoscaling, private subnets, and any copy
of backups outside the region.
