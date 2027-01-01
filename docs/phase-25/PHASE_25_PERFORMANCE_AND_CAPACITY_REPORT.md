# Phase 25: performance and capacity

**Nothing has been measured.** No benchmark, load test, query plan or volume estimate exists.

To measure, on a throwaway database with representative volume: first 400-day pass per source; routine pass; queries over
30 and 400 days with splits; a 20-measure report; effect on support transactions while rebuilding; fact table size.

Expected weak points: unbatched first pass; the case projection's sub-queries; percentile queries over long windows;
experiment results, which query once per measure per experiment each time the screen opens; platform usage, which scans
all workspaces.
