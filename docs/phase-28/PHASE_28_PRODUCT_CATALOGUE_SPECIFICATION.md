# Catalogue

A plan version has a key, version, name, currency, interval (month or year), price in minor units, trial days, and limits.

States: draft → published → retired. Published by a second operator. Retired plans keep their subscribers; no one new can join.

The console offers only the latest published version of each key. The database accepts any published version.

No plan is shipped. Example file for `plan-draft` (shape only; the numbers are placeholders, not proposed prices):

```json
{ "key": "example", "version": 1, "name": "Example", "currency": "USD", "billing": "month",
  "amountMinor": 0, "limits": [ { "entitlement": "seats", "limit": 3, "mode": "hard" } ] }
```
