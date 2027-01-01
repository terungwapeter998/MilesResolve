# Tracing

**Built:** each public request gets a new trace id, returned as `x-request-id`; log lines inside it carry it. Event handlers log
under the event's correlation id. Caller-supplied trace headers are ignored.

An event also stores the trace of the transaction that wrote it (`app.event.trace_id`), and its handlers continue it.

**Not built:** `traceparent` is not sent on outbound calls; no spans are timed or exported. This is correlation, not
distributed tracing, and gate 10 is not met.

**Next:** add `traceparent` in `libs/transport`; adopt an exporter when a backend exists.
