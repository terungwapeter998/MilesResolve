# Remaining risks

| Risk | Severity | Action |
|---|---|---|
| Untested triggers on core write paths could block messages or AI work | critical | throwaway database first |
| Provider interfaces wrong | high | sandbox |
| Wrong tax rate or treatment entered, or a country needing more than one rate | high | adviser confirms before approval |
| Recognition policy not confirmed by an accountant | medium | confirm before relying on figures |
| One operator can mark invoices paid or refunded | high | two-person |
| Invoice number reuse after restore | high | reconcile before release |
| Suspension with no grace: a provider outage or slow bank transfer on the due date suspends a paying customer | high | accepted by owner; warnings sent beforehand |
| Notices reach nobody until a mail gateway is set | high | set `MR_NOTICE_URL` |
| A draft invoice nobody finalises never falls due | medium | `drafts_waiting` alert |
| Stripe event coverage: delayed methods rely on polling | medium | sandbox |
| Provider notices retained indefinitely | medium | purge rule |
