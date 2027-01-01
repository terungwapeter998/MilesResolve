# Pricing and versioning

- Flat fee per period, charged in advance.
- Per seat and tiered (`plan_price`): graduated or volume, optional fixed amount per tier; per seat is one open tier; free units are a zero-priced first tier. Billed after the period on the peak count (seats, connectors) or the period's total (other keys).
- Allowance with overage per started block; not for seats or connectors, and not together with tiers on one key.
- Hard limits. Per-customer plan versions.
- Not supported: coupons, add-ons, one-off charges.
- A price never changes in place. A new version does not move existing subscribers.
- `plan-simulate` shows one period for stated usage, without proration.
- An upgrade is immediate only when the flat fee rises; the per-unit prices in force at period close apply to the whole period.
- Downgrade over capacity: nothing is removed; new members and connectors are refused where the limit is hard.
- Tax: not modelled.

Example per-seat price: `{"entitlement":"seats","model":"graduated","tiers":[{"upTo":3,"unitMinor":0},{"upTo":null,"unitMinor":0}]}` (put your price in the open tier).
