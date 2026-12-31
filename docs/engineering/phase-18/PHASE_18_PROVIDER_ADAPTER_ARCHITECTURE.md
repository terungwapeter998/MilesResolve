# Adapters

`Adapter = { name, dispatch, lookup }`. The host passes signing and transport in, so the execution module imports no other module and a test can pass its own transport.

Transport (`deliver.ts`): HTTPS POST only, certificate checked, no redirects, private and local addresses refused at connection time, 10 s limit, response discarded unless a lookup asks for at most 4 KiB. Addresses are operator-configured, never tenant input.

Adapters receive one destination's secret and nothing else. Their answers are parsed into a fixed set of results; provider text is not stored.
