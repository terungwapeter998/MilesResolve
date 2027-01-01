# Invoice lifecycle

`draft → open → paid`, `draft|open → void`.

- Number `MR-########` given at finalisation without gaps. Due 14 days after.
- Tax is calculated at finalisation, at the approved rate in force that day for the account's country; it adds a `tax` line. Exempt and reverse-charge accounts get none, with a recorded reason.
- A draft with an amount and no rate cannot be finalised; it raises `tax_rate_missing`.
- A draft shows the amount before tax. Total must equal its lines; amounts never change; no deletion.
- Paid when confirmed payments plus approved credits cover the total.

The download shows seller (`seller-set`), customer, tax number, subtotal, tax and total. Whether that satisfies any country's tax invoice rules has not been assessed.
