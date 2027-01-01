# Entitlement reconciliation

Entitlements are computed on demand, so there is no provisioned copy to drift from the subscription.

What can drift is a period counter. `detect` compares each recent counter with its usage events plus open reservations and opens `counter_drift`. Nothing is auto-repaired.

Count limits are counted from the source rows each time.

Not built: repair command for a drifted counter (a `usage-correct` changes both sides equally); check for reservations left `reserved` by a task that never finishes.
