# Performance

**Nothing measured; no capacity is claimed.** Known limits from the code: each worker sends one action and makes one lookup per workspace per pass, sequentially, with a 10 s limit per call; up to 50 callbacks are applied per workspace per pass. Queue discovery scans open rows. Sends, lookups and workflow moves share one loop, so a slow receiver delays the others. More workers add throughput through `SKIP LOCKED`.
