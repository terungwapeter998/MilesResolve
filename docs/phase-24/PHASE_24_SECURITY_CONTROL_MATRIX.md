# Phase 24: control matrix

| Control | Enforced in | Verified |
|---|---|---|
| Tenant isolation | RLS | yes |
| Permission on change | triggers and routes | routes yes; direct SQL partly |
| Permission on read | routes | yes; a direct database login of the same tenant reads the metadata |
| Evidence for a join | trigger | yes |
| Immutable decisions and preferences | grants and triggers | yes |
| Single-use codes | trigger, partial unique index | yes |
| Takeover exclusivity | epoch update | yes |
| Contact withdrawal | triggers on actions | function only |
| Rate limits on these routes | none specific | no |
