# Keys

Files in `MR_LEDGER_KEY_DIR`: `active`, `<id>.key` (private, PKCS8, unencrypted, mode 0600), `public/<id>.pem`. Only the ledger process mounts it. Create or rotate with `node apps/ledger/keygen.ts <dir> <new id>`; old public keys stay, so old checkpoints verify.

**Compromise:** stop the ledger, preserve database and anchors, create a new key, record the time. Checkpoints by the old key are trustworthy only as far as an anchor copy held elsewhere agrees. Nothing is re-signed.

A lost private key costs nothing past; make another. A lost public key makes its checkpoints unverifiable: keep copies. No KMS or HSM, no key-use audit, no separate encryption key.
