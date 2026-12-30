# Phase 12 — Disclosure

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Inputs: tenant policy (enabled, providers, highest class, maximum retention, regions), text class, model's declared retention,
region and class. Class is at least personal; card numbers or safety subjects make it sensitive. Addresses, phone and card numbers
are removed before sending; **names and free-form identifiers are not**. Published passages are sent unredacted. Unknown retention
or region never satisfies a restriction.
Not covered: consent or legal basis; verification of the provider's actual retention or training terms.
