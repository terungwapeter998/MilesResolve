# Keys

Separate cells get separate keys only if each is set up with its own `deploy/secrets`. Nothing checks that.

New in this phase: the webhook master key (`deploy/secrets/webhooks/master`). Endpoint secrets are derived from it, never stored. Losing or changing it changes every signing secret; there is no rotation of the master key itself.

Not built: managed KMS, per-region or customer-managed keys, envelope encryption, verification of disk encryption.
