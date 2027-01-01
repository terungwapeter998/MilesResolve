# Chain

One chain per workspace, plus one for platform changes with no workspace. A transaction advisory lock makes one sealer at a time per chain; the primary key (workspace, sequence) forbids a second record at a position, so a fork cannot be stored.

Order is capture id at sealing time: it follows cause for one source row, not across rows whose transactions overlap. No global chain. Up to 500 records per workspace per pass. No segmentation; a chain grows without bound.
