# Evidence and provenance

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`app.identity_source`: system, account, `authoritative` flag, revocation. Registered by a person with `customer.administer`. Trust is this one flag; there is no score.
`app.identity_evidence`: source, record id, SHA-256 of the normalised assertion, normalisation version, observed and recorded time. Unique per source, record and digest, which makes reprocessing harmless. No values are copied into it.
Identifiers and facts name the source they came from. Evidence and decisions are never updated or deleted.

Conflicts stay visible: two current values of a fact are reported as a conflict; contradictory identifiers give a `CONFLICT` decision and a duplicate candidate.
Not captured: how strongly a source was authenticated (the intake signature is on the receipt), and verification evidence beyond a method text.
