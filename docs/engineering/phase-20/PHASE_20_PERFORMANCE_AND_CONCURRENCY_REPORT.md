# Performance

**Nothing measured; no targets set.** Concurrency controls in code: version on updates, advisory lock in intake, primary key per receipt, unique live escalation and resolution, row locks in the sweep, one counter row per workspace (serialises case creation). Likely costs: the sweep reads all open cases every few seconds; history grows without bound.
