# Observability

Gauges `mr_support_open`, `_unassigned`, `_breached`, `_intake_set_aside`; alerts for set-aside messages and a failing support loop; logs carry error codes only. No latency measures. If the worker stops, no alert specific to support fires beyond process monitoring, and breaches are recorded late.
