# Architecture

```
domain tables ─trigger─► ledger.intake ─ledger.seal()─► ledger.evidence (chain) + ledger.payload
                                              │
ledger process (apps/ledger): seal · sign checkpoint ─► anchor files + ledger.checkpoint
                              verify · reconcile · expire
console ─► modules/evidence: reconstruct · export · cases · holds · retention · redaction
apps/ledger/verify-export.ts: checks an export with public keys only
```

| Mandate part | Here |
| --- | --- |
| Intake gateway, normalisation | `ledger.capture` and the `ledger.producer` allow-list |
| Classification | `ledger.class`, producer authority |
| Ledger, integrity | `ledger.evidence`, `ledger.seal`, checkpoints, `verifyChain` |
| Reconstruction | `modules/evidence` store and `completeness.ts` |
| Reconciliation | `ledger.detect`, `ledger.discrepancy` |
| Query and export | console routes, `exportPackage` |

The ledger reads domain records; it changes none. Modules are not imported across boundaries.
