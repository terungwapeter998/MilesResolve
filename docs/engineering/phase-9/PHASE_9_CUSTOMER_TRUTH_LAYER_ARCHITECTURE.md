# Customer truth layer

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

It is not a store. It is the owned tables, read through the module interface, showing for each item its source, verification and time. There is no projection, cache or search index, so nothing can drift from the record. Add one only when measured latency requires it, with rebuild from these tables.
Other modules must not query `app.customer_*`: the module boundary checks imports, but **the database does not stop another module's SQL**, since all run as `mr_app`.
