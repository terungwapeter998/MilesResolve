# Performance

**Nothing measured.** Known costs from the code: one extra insert, and a subtransaction for the actor, per captured change; sealing is sequential per workspace; verification re-reads every record hourly; reconstruction's reference hops scan a workspace's payloads; reconciliation scans all actions every ten minutes. The last three grow without bound and will need work before large volumes.
