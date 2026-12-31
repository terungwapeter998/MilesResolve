# Production quality monitoring (design only)

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Nothing is implemented. Proposed sources, all aggregates read through each module's API: interpretation corrections
(`interpretationStats`), proposal approve/reject rates, `ai.provider_hour`, knowledge statistics, agent handoffs.
Proposed signals: intent, language and channel distribution change; correction and rejection rate; accepted-output rate; cost
and latency. Keep observed output, human correction, verified outcome and unknown apart. No raw content; sampling into
datasets needs an authorised redaction step (not built). A distribution change is a prompt to re-evaluate, not a finding of
failure. Thresholds and owners are undecided.
