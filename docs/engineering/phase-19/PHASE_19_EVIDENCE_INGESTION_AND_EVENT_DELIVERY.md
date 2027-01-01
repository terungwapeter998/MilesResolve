# Ingestion

There is no event intake: the trigger writes the intake row in the producer's transaction. So: committed together or not at all, no duplicate delivery, no replay, no producer credentials to manage. The producers are the 37 rows of `ledger.producer`; applications cannot add evidence of their own.

States: captured (intake) → sealed (chain) → checkpointed. Sealing moves rows; a failed pass leaves them waiting.

A capture error aborts the business change (fail closed). Operator escape: set the producer's `enabled` to false, which creates a gap; only action gaps are detected.

Payloads over 16 KiB are refused, which would abort the change.
