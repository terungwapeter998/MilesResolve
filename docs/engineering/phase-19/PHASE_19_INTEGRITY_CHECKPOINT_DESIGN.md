# Checkpoints

About every minute, for each chain that grew: sign the head, write `<anchors>/<workspace>/<sequence>.json` once (never overwritten), store the row. The database accepts a row only if the chain digest matches the record at that sequence.

Verification compares the walked chain with stored and anchored checkpoints, and reports a stored one with no anchor.

The supplied compose volume is on the database's host: it is not an independent boundary. Use storage with its own administrators and retention lock. No publication to a third party.
