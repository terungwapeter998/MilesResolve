# Knowledge and grounding evaluation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Retrieval: `knowledge_retrieval` searches the evaluation workspace's published library as the running principal (needs
`knowledge.read`) with purpose `support` or `customer_reply`. Expected `relevant` titles; an empty list means nothing should be
found. The fixtures must be published first; the dataset does not create them, and the knowledge version is not recorded in
the run beyond the strategy, so comparisons across changed fixtures are not controlled.

Grounding: `cited_reply` with passages given by the case; the gateway validation rejects citations of passages not supplied.
Claim support beyond that needs a rubric and a person. Retrieval followed by generation is not evaluated end to end.
Scenarios S031-S050.
