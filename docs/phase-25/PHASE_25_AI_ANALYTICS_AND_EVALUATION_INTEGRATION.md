# Phase 25: AI and evaluation figures

- Calls: count, failures, median latency, calculated cost; split by model and task.
- Human correction: share of proposals rejected.
- Agents: share of runs handed to a person.
- Evaluation (Phase 14): latest report of each run gives passed and failed; pass rate is passed over both. Pending and
  unevaluated cases are excluded. Run spend is on the fact.

Model confidence is not read anywhere. Offline evaluation and live outcomes are shown separately and not joined: nothing
records which evaluated configuration produced a given resolved case. Agent and tool configuration attribution is not
built. Cost comes from the price recorded on each attempt, not from a provider invoice.
