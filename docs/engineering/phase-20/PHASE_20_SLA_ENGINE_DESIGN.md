# Service levels

Targets per priority: first response, resolution, warning percentage, pause on customer or provider. They are copied onto the case with its calendar when priority or queue changes (and on reopen), so configuration edits do not rewrite existing cases. No target configured: the case says so.

First response: the first message on the case that the receiving system took, or an approved AI reply sent. Pausing stores remaining business minutes and recomputes the deadline on resume. The sweep records warning and breach once each and escalates a breach. States shown: none, on_track, warning, paused, met, breached. No exempt state. The first-response clock does not pause.

A priority change recomputes from the creation time, so time paused earlier is not given back.
