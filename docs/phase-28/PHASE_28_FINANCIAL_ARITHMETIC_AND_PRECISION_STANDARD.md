# Arithmetic

- Amounts: `bigint` in the database, `BigInt` in code, strings across boundaries. No floating point in amounts.
- Unit: the currency's smallest unit as the operator states it.
- Proration and credit tax share: half-up to one unit. Overage: started blocks, rounded up.
- Tax: rate in parts per million; applied once to the invoice subtotal, half-up. Prices exclude tax.
- Revenue by month: cumulative rounding, so months add up to the line exactly.
- No negative invoice lines; reductions are credit notes.
- Provider amounts outside JavaScript's safe integer range are not accepted as paid.

Caution: providers define minor units differently for a few currencies. Confirm each before selling in it. Some tax authorities require per-line rounding; this rounds per invoice.
