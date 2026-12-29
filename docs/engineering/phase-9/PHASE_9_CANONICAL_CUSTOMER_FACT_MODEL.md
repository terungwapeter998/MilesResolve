# Customer facts

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`app.customer_fact`: attribute from a fixed catalogue (`display_name`, `preferred_language`, `company_name`, `postal_address` sensitive, `date_of_birth` sensitive), value, source, verification, `effective_from`, `recorded_at`, supersession.
- Never overwritten: a newer fact supersedes.
- Verified needs a person with `customer.verify`; only a person replaces a verified fact.
- Latest does not win: several current values are a conflict until a person supersedes one.
- Two times are kept (effective, recorded); full bitemporal queries are not built.
No attribute has a named authoritative source system yet; that needs real integrations. No values are typed beyond text.
