# Refunds and credits

Credit note: requested by one operator, approved by another, reason 10+ characters, never above the invoice total. It reduces what is owed; on a paid invoice it does not move money and opens an `overpaid` exception until dealt with.

Refund: performed in the provider's dashboard, then `payment-refunded`. Single operator, no amount or partial refund. This is weaker than the directive requires.

Write-off: void an open invoice. Single operator.
