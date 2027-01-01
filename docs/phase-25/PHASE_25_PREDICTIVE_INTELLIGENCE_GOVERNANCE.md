# Phase 25: forecasting

- Only daily counts, 14 days ahead. No prediction about a customer or a person.
- Needs 63 days from the first recorded one; complete UTC days only.
- Two methods: mean of the same weekday over four weeks, and that plus the recent trend. The one with the smaller error
  on held-out past weeks is used and named.
- Range: 10th to 90th percentile of those errors. It is not a guaranteed 80% interval and does not widen with distance.
- Every forecast is stored; the screen compares past ones with what happened and flags a method that no longer fits.
- A forecast triggers nothing and authorizes nothing.

Choosing the method on the same errors used for the range makes the range somewhat optimistic. No holidays, campaigns or
outages are known to it.
