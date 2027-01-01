# Phase 24: API (staff only; prefix `/api/continuity`)

| Method and path | Body | Permission |
|---|---|---|
| GET `/conversations` | | support.read |
| POST `/associate` | | support.work |
| GET `/conversations/{id}` | | support.read |
| POST `/conversations/{id}/handling` | human, epoch | support.work |
| POST `/conversations/{id}/messages` | receiptId | support.work |
| POST `/conversations/{id}/separate` | receiptId | support.work |
| POST `/conversations/{id}/handoffs` | connectionId, hours, reason | support.work |
| POST `/handoffs/{id}/cancel` | | support.work |
| POST `/handoffs/redeem` | receiptId, code | support.work |
| POST `/preferences` | customerId, channel, status, source | support.work |

Errors as elsewhere in the console. A stale epoch is 409. No customer-facing API exists.
