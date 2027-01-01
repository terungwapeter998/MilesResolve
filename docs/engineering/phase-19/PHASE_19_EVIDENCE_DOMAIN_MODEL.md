# Domain model

**Record:** id, workspace, sequence, producer (also the evidence type and its version, `mr1`), class, authority, source row, state at the time, action, workflow and correlation ids, actor, database login, three times, payload digest, record digest, chain digest. **Payload:** the allowed columns as JSON text, erasable.

**Around it:** annotation (typed relation or note), discrepancy case, hold, retention rule, erasure, access, export, checkpoint, verification.

Causation is carried by shared action, workflow and request ids; no separate causation graph is stored. Customer references exist only where a source row holds them.
