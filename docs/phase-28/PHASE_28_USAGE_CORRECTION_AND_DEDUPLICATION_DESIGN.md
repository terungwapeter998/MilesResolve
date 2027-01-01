# Correction and deduplication

Delivery may repeat; uniqueness on (tenant, meter, source) keeps one event.

`usage-correct <tenant> <event> <change> <reason>`: an authenticated operator, a stated reason of 10+ characters, never below zero in total, counted in the original's period. The original is untouched.

A correction after an invoice is finalised does not change it; issue a credit note. A single operator may correct usage: consider requiring two.
