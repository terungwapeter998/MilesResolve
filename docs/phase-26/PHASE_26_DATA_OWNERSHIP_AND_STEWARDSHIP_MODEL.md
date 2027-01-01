# Phase 26: ownership and stewardship

Technical ownership: one module per table, in `architecture/data-ownership.json`, checked by
`tools/ci/check_sql_ownership.py`.

Accountable people: the `owner` field of a purpose or control entry. No person is assigned to each table, and the platform
does not know a tenant's organisation.

Governance reads other modules' tables to find a person's data and to preview enforcement; it writes only its own, and asks
the owner's function to erase.

Open: the operator and each tenant must name their data owners and privacy contact.
