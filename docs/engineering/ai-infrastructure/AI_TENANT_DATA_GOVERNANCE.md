# Tenant data governance

Written 2026-12-22 by the implementing agent. Not independently reviewed.

- Tenant comes from the signed token the server mints; nothing in a message or model output chooses it.
- No policy row means off. Only a person with `ai.administer` and a second factor changes it.
- The policy sets providers, most sensitive data, longest retention, regions, monthly and per-request budget, automatic triage. Unknown retention or region never satisfies a limit.
- Sent: the message's words only. No sender, headers, attachments or customer record. Email addresses, card numbers (Luhn) and phone numbers are removed first; **names, street addresses and order details are not**.
- A card number or a safety matter classifies the message as sensitive.
- Content is read through a separate login that sees only one tenant's messages; the application role still cannot.

## Retention
| Data | Kept |
|---|---|
| Customer content | BC-03 rules; no copy is made |
| Model output (proposals) | emptied when the message is erased |
| Prompts | indefinitely; no customer data |
| Tasks, attempts, usage, ledger | **no expiry yet** (identifiers and counts, no content) |
| Evaluation data | synthetic only |

Provider terms: nothing here establishes zero retention. Record what your contracts say before registering a model.
