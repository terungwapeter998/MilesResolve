# Revenue reporting and recognition (never run)

`node apps/operator/cli.ts revenue [months] [file.csv]`, per currency:

| Measure | Meaning |
|---|---|
| revenue: recognised / in progress / deferred | without tax, by month earned |
| invoiced | finalised, not voided, with tax |
| credited, collected, refunded, net | credits and payment records |
| owed, overdue | open invoices now |
| booked | flat recurring fee per month now |

## Recognition policy (proposed; have your accountant confirm it)
- Flat fee: evenly by time over the period it covers. A month part-covered gets its share.
- Upgrade difference: over the rest of the period.
- Per-seat, tiered, overage: at the end of the period measured.
- Credit or void: taken back along the same schedule; closed months never change, their share lands in the current month.
- Refunds alone do not change revenue: issue a credit note.
- Tax is never revenue.

Not included: usage not yet invoiced (no accrual), draft invoices (an unfinalised invoice's revenue is missing until finalised, and is then dated to its service months, including past ones), write-off treatment, currency conversion. Entries are append-only in `commercial.revenue_entry`.

Caveat: finalising a draft late does add to months already reported.
