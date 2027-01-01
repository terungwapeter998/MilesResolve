# Versioning (proposed policy)

- The major version is in the path. Within v1: fields, endpoints and event types may be added; none removed, renamed or given a new meaning.
- A breaking change goes to v2, with v1 kept at least 12 months after notice.
- Clients ignore unknown fields and event types.

No deprecation headers or compatibility check against the previous description exist yet.
