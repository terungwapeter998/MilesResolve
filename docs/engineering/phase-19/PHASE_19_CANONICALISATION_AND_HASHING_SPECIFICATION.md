# Encoding `mr1`

Each part is `<UTF-8 byte length>:<value>`, or `~` when absent; parts are concatenated.

Record digest = SHA-256 of: `mr1`, id, workspace, sequence, producer, class, authority, source key, state, action id, workflow id, correlation id, actor, database login, occurred, captured, sealed, payload digest. Times are whole microseconds since 1970 UTC; numbers are decimal text; ids are lower-case.

Chain = SHA-256 of `mr1c`, previous chain (64 zeros first), record digest. Signature over `mr1s`, workspace, sequence, chain.

The payload is stored as the exact text that was hashed, so no re-serialisation and no Unicode normalisation happens. Implemented twice: SQL (`ledger.canonical`) and `domain/chain.ts`. **Their agreement is untested.**
