# Metering architecture

Database triggers record usage in the same transaction as the fact. No client can submit usage; there is no usage API.

Each event: tenant, meter and version, quantity, source row, occurrence and recording time. Uniqueness on (tenant, meter, source) makes repeats harmless.

A meter and an invoice are independent: events exist for workspaces with no subscription, and invoices read them by period.

Missing from the directive's event shape: account, price reference, correlation, schema version. They are derivable through the subscription and the source row.
