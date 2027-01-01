# Technology

Existing: TypeScript on Node, PostgreSQL, plain browser scripts. All retained; no dependency added.

| Question | Decision | Rejected | Why | Risk |
| --- | --- | --- | --- | --- |
| UI framework | none | React and similar | would be a second frontend and a build step | scripts grow hard to maintain |
| Updates | polling a hash | WebSocket, server-sent events | browser streams cannot send the bearer token; new channel to secure | delay up to the interval |
| Overviews | live queries | projections, cache | no staleness or rebuild; volume unknown | slow at scale |
| Ownership | console team, same as other screens | | | |
