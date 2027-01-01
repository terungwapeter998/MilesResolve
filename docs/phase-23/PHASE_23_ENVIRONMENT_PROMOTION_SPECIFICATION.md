# Phase 23: environment promotion

draft, testing, staging, production, with the same immutable version throughout. The database refuses a step whose
predecessor never published that version (C-45, C-54).
Testing and staging are review records: there is no separate runtime, data or credential set behind them.
Plan entitlements are not considered (no Phase 28).
