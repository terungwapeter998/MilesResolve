# Scoring and metrics

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- Rates: successes/n with a Wilson 95% interval; n = 0 gives null.
- Precision, recall null when undefined; F1 = 2TP/(support+predicted). Macro F1 averages classes present in the expected
  labels; weighted F1 weights by support. Per-class false positive and false negative rates.
- Retrieval (k=5): recall@k, precision@k over k, reciprocal rank, NDCG@k with optional grades, hit, duplicates.
- Calibration: Brier, ECE over 10 bins, reliability bins; only for a real signal.
- Agreement: raw, Cohen, Fleiss. Comparison: exact McNemar, Holm adjustment over fields. Percentiles: nearest rank.
- Pass rate counts settled cases only; pending and not-evaluated cases are reported beside it and block the gate.
- A case passes only if every check passes.
