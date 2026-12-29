# Cost

Written 2026-12-22 by the implementing agent. Not independently reviewed.

Prices are per model with a version, in millionths of a US dollar. Before each request the worst case is reserved; the database refuses it if the per-request limit or month's budget would be exceeded. Afterwards cost is calculated from reported tokens, or the worst case is kept and marked estimated.
Figures are calculations, not provider bills. Tiered, cached and regional pricing are not modelled. Evaluation runs are billed by providers and are not counted against any tenant.
