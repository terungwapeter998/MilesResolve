# Integrity after recovery

By design, unverified.

- `pg_dump` takes one consistent snapshot; constraints are rebuilt on restore.
- **Duplicate actions**: a restored database may show sent actions as unsent. The hold stops sending; the operator must ask
  receivers before release. Nothing reconciles automatically, and releasing early can re-send.
- **Deleted data**: erasures after the restore point come back until the journal is replayed and the erasures redone. The hold
  stops purging so that lost legal holds cannot cause loss.
- **Access**: revocations after the point are undone; the hold does not stop sign-in.
- **Evidence**: a chain behind the anchors is reported truncated. Keycloak and application databases are dumped at different
  instants and may disagree about recent users.
- **External systems** are ahead of the restored state: connector sync converges; sent messages are not recalled.
