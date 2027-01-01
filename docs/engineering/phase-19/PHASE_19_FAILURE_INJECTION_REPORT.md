# Failure injection

**Not performed.** Intended behaviour: a database failure or kill during sealing rolls the pass back; a missing key stops signing only; a full anchor disk stops checkpoints (anchor is written first); a stopped ledger process leaves records waiting. None is demonstrated.
