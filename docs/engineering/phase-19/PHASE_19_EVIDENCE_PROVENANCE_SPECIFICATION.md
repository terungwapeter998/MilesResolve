# Provenance

- **Source:** the producer (one table, one trigger) and the source row's key.
- **Writer:** `db_user`, the database login; `actor`, the principal of the verified token, or empty for runners and operators.
- **Authority:** `system_record`, `acknowledgement`, `provider_assertion`, `human_assertion`, `model_output`, `verified_outcome`. An action state carries the Phase 18 evidence level.
- **Transformation:** only column selection and SHA-256 of free text (`*_sha256`). Encoding version `mr1`.

A record says what a table said. It does not make it true.
