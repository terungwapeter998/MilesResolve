# Decisions

| ADR | Decision | Why | Cost |
|---|---|---|---|
| 01 | One account, many workspaces; one payer per workspace | agencies and groups | no split billing |
| 02 | Commercial suspension is separate from workspace suspension | a debtor must still sign in, read and pay | two notions of suspended |
| 03 | Enforce in database triggers | cannot be bypassed by a new code path | coupling to others' tables |
| 04 | Inbound messages are never refused | refusing loses customer messages | can exceed an allowance |
| 05 | Over an AI limit the task is recorded `denied` | message kept, a person can act | no AI draft |
| 06 | Upgrade at once, prorated; downgrade at period end | no lost access, no refunds to compute | upgrade precedes its payment |
| 07 | Invoices drafted by the worker, finalised by a person unless set otherwise; tax calculated at finalisation | a person checks amount and tax treatment | manual step |
| 08 | Integer minor units; half-up | exact | — |
| 09 | Ask the provider; a webhook is only a hint | forged or replayed notices cannot confirm | extra call |
| 10 | Empty catalogue shipped | no prices or rates are invented | must be loaded |
| 11 | Suspend the day an invoice becomes overdue (the day after its due date) | owner's decision | a late bank transfer or provider outage on the due date suspends the customer |
| 13 | Per-seat and tiered charges are billed after the period, on the peak count | no mid-period proration, no loss from removing a seat before close | first invoice shows only the flat fee |
| 14 | Events and notices are written with the change and sent by the worker | nothing announced that did not happen | short delay |
| 12 | Grants and credits need two operators | separation of duties | needs two people |
